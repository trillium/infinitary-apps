# The captain's typed words press a card's button

- Status: kept (upstream main 7fdd090c2 and release v0.8.17 have no catalog line that presses a card's button for the first mate)
- Commits: `64bf14b62` `92f52ce6a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

`app_change` with the line `card-press` presses a declared button on an open card as the captain's click, through `CardActions.act`, on words the captain typed and the first mate cites with `from`. The value is `card`, `version` as `cards` prints it, `button` and `answers` by question name. The host reads the button's consents with `consentKindsOf` and holds them against where the words came from; a connected program's words press only with its `answer` ability and the ticks the button needs, never a `connector` consent. A page button refuses when no window can open it, and written answers must be quoted from the cited words. A card read at another version presses nothing and is answered with the card as it is now. A danger or discard button reads back first. A button that goes with typed fields or an administrator's password refuses and its card is brought forward. The card's evidence keeps `fromWords`.

## Why

The captain uses voice and cannot easily navigate cards: what they say in the panel should press the button they would have clicked.

## Where it lives

src/shared/cardPress.ts, src/shared/cardPressActions.ts, src/shared/actions.ts, src/shared/actionCoverage.ts, src/shared/wordsAuthority.ts, src/shared/cards.ts (`fromWords`), src/core/connector/cardPress.ts, src/core/connector/cardGate.ts (`consentsAsked`), src/core/connector/connector.ts (`holds`, `as`), src/core/askedOnWords.ts, src/core/dispatcher/catalogDispatch.ts, src/core/dispatcher/fork_catalogDispatch.ts (the run that records a press on typed words), src/core/orchestrator/cardActions.ts, src/core/orchestrator/cardEvidence.ts, src/core/orchestrator/firstmateTools.ts, src/core/pi/appTools.ts, primitives/app-actions.md, primitives/cards-and-consent.md, docs/connector.md, docs/card-authoring.md, docs/card-evidence.md

It edits files shared with upstream: src/shared/actions.ts, src/shared/actionCoverage.ts, src/shared/cards.ts, src/core/connector/cardGate.ts, src/core/connector/connectorTools.ts, src/core/dispatcher/catalogDispatch.ts, src/core/orchestrator/cardActions.ts, src/core/orchestrator/cardEvidence.ts, src/core/pi/appTools.ts.

## Checked against upstream

Upstream main 7fdd090c2 and release v0.8.17 list `inf:cards:act` among the captain's card clicks (`ACTION_EXCEPTIONS`) and offer the first mate no press.

## For the merge

Keep. Where upstream adds a button kind that needs the person at the window, place its host operation in `HOST_OP_PLACE` (`grants.ts`) so `windowOnlyReason` refuses it here too.
