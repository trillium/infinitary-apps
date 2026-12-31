# The decision service can report each model call it makes

- Status: kept
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: the Jev capture no longer records decision model calls
- Forwarded: no
- Present in the tree: `src/core/decisions/fork_decisionCall.ts` `src/core/decisions/fork_decisionCall.test.ts` `release-notes/changes/jev-capture-decision-call.json`

## What

`DecisionModelsOptions` gains an optional `capture` callback and an optional
`now` clock (default `Date.now`). Every model call `decide()` starts reports
once to `capture`, after the usage loop, as a `DecisionCall`: one decision id
per `decide()` call, shared by the native call and the adapter's fallback for
it, which carries `fallbackFor` naming the native model id it answers for; the
call's start (`at`) and duration (`ms`); the model, caller, state and
questions the call was given; and the run it returned, snapshotted so the
fallback's later merge into the native run's answers does not rewrite the
native capture. The test question asked by `check()` and a use switched off
ask no model and capture nothing. A capture that throws changes nothing: the
answers are returned as before.

The bulk lives in `src/core/decisions/fork_decisionCall.ts`; upstream's
`decisionModel.ts` takes a small hook: an import and re-export, two option
fields, a decision id registered against the questions object each `run()`
is given (the fallback's too, naming the native model), and one report
call after its usage loop.

## Why

Piece 1 of the Jev capture (Beadhive `bhfork-1zf`): later pieces record what
the decision service asked and what each model answered, so a decision can be
replayed and checked. The capture belongs to the fork's own record-keeping, so
it stays behind an optional callback upstream has no use for, and it never
changes an answer.

## Where it lives

src/core/decisions/fork_decisionCall.ts, src/core/decisions/decisionModel.ts, src/core/decisions/fork_decisionCall.test.ts

## Checked against upstream

Upstream `DecisionModels` has no capture callback and no injectable clock.

## For the merge

`decisionModel.ts` takes the small hook named above; everything else is a
new `fork_` file or a record.
