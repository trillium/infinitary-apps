# The shared card page's browsers job may take a Linux kind

- Status: kept (compared with upstream main a5f3b9c006)
- Commits: `21b112280` `2c62251b0`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/share-page.yml` `tests/share-page-browsers-runner.test.ts` `tests/release-workflows-runners.test.ts` `docs/testing.md` ("Each Linux job's kind") `docs/card-links.md` ("Testing the page")

## What

The shared card page's `browsers` job in `share-page.yml` reads the repository variable `LINUX_QUEUES` under the kind `browsers`, as `docs-site.yml` reads its `light` kind.
For this project's own pushes and pull requests, a named `browsers` queue takes the job; an outside contributor's pull request takes `ubuntu-24.04` whatever the variable says, and an unset variable, an empty one or one without `browsers` keeps `ubuntu-24.04`.
The fork's home leaves the kind unset; it is set only while a place with root serves its queue.

## Why

The job installs the three browsers' system libraries with root, which GitHub's hosted machines give.
The fork's own Linux places have no sudo, so the job cannot run on them as they are; its target place is a container with root inside, which a queue can offer.
The job takes its own kind, not `LINUX_RUNNER`, so that naming the Linux runner for other jobs does not move it onto a place without root.

## For the merge

The edits to upstream's `share-page.yml` are its `browsers` job's `runs-on:` line and its comment, and its `cache:` line, which is now `runner.environment == 'github-hosted'` as the other installing jobs are; `docs/card-links.md`'s "Testing the page" section also changed, to say the page runs on Linux, hosted unless the `browsers` kind names a queue.
A merge of upstream that rewrites any of those lines must put the fork's version back: the `runs-on:` line keeps the guard, so the job reads `browsers` only when the event is not an outside pull request, and the `cache:` line keeps the hosted-only condition, so a self-hosted run skips the cache.
No test fails when an upstream merge puts the `cache:` line or the `docs/card-links.md` sentences back, so the merge must check them by hand.
The comment above `release-workflows-runners.test.ts`'s `share-page.yml:browsers` entry is also the fork's, and keeps the job in its hosted list because `LINUX_RUNNER` never reaches it.
`tests/share-page-browsers-runner.test.ts` evaluates the job for this project's own pull request, an outside one, a push, and an unset or other kind, and fails when the guard or the kind is lost.
`docs/testing.md`'s kind table has a `browsers` row; a merge that takes upstream's version of that table must put it back.

## Where it lives

.github/workflows/share-page.yml, tests/share-page-browsers-runner.test.ts, tests/release-workflows-runners.test.ts, docs/testing.md ("Each Linux job's kind"), docs/card-links.md ("Testing the page")
