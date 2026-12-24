# CodeRabbit's review status messages are off on the fork

- Status: kept (compared with upstream main; upstream has no CodeRabbit configuration file)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

The repository's `.coderabbit.yaml` sets `reviews.review_status` to `false`, so CodeRabbit stops posting its status comment on every pull request, including its note that it will not review a project with fewer than 10 stars.

## Why

The fork is a personal project with fewer than 10 stars, so CodeRabbit's stars rule skips it and posted that comment on every pull request, waking crewmates to read it.

## Where it lives

.coderabbit.yaml, release-notes/changes/coderabbit-review-status-off.json
