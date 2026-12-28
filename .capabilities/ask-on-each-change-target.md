# Ask on each change as a fork project's Target project

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `124c01bab` `a163afc74` `f512b8274` `f1d85231d`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A project that is a fork offers Ask on each change as its Target project, and the first mate asks where each change goes.

That card's four choices broke words inside their buttons, so the fork also has its own rule for every card's buttons: labels wrap at their spaces to keep one row, and a group whose word would break wraps whole buttons onto more rows instead. The default keeps Chat beside it on the last row, and the choice before it moves up a row when the three do not fit.

## Why

A fork's change may belong in the fork or upstream, and the captain decides each time.

## Where it lives

src/core/orchestrator (starts.ts, hostOps.ts, firstmateContext.ts), src/core/pi/taskTools.ts, docs/forge.md

The buttons' rows: src/renderer/src/app/stage/StackedCard.tsx (`pairLast`, `withChat`), src/renderer/src/cards/footerLift.ts (`useWholeWordGroups`), which finds the pending word by the `data-button-pending` mark in src/renderer/src/design/core/Button.tsx, tests/browser/brokenWords.ts, tests/browser/card-footer-whole-words.test.tsx, tests/browser/approval-card-five-actions.test.tsx

## Checked against upstream

No upstream file or commit mentions an ask-each-change target.

Release v0.8.20 205dcebba keeps each label on one line and wraps whole buttons wherever a group is wider than its row; it binds the default to Chat with `withFooterEnd`, which the fork's rows now use too.

## For the merge

Keep.
