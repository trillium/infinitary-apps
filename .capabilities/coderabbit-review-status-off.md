# A CodeRabbit review_status setting that does not stop its stars note

- Status: kept (compared with upstream main; upstream has no CodeRabbit configuration file)
- Commits: `aa05f8ed0` `af6e4c359`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The repository's `.coderabbit.yaml` sets `reviews.review_status` to `false`, which does not stop CodeRabbit's note that it will not review a project with fewer than 10 stars: pull request #280 still got that note with the file in place. The file is a no-op for that note. The fix is outside the repository (see below).

## Why

The fork is a personal project with fewer than 10 stars, so CodeRabbit's stars rule skips it and posts that note on every pull request, waking crewmates to read it. The stars note stops only outside the repository: the fork is removed from the CodeRabbit GitHub App's repository access, an account-level change the captain approves.

## Where it lives

.coderabbit.yaml, release-notes/changes/coderabbit-review-status-off.json
