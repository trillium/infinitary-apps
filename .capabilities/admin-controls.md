# A chosen program can change settings itself

- Status: kept (compared with upstream v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream serves its app actions to a connected program the captain chooses
- Forwarded: no
- Present in the tree: `src/core/connector/fork_adminControls.ts` `src/core/accounts/fork_moveSignIn.ts` `docs/helper/fork_admin-controls.md`

## What

A service holding `adminControls` in `connector.json` is served `app_state`, `app_change` and `move_sign_in`.

## Why

The captain asked for the program they talk to to change account settings and move sign-ins between their computers itself.

## Where it lives

src/core/connector/fork_adminControls.ts, src/core/connector/fork_adminRecord.ts, src/core/accounts/fork_moveSignIn.ts, src/core/connector/store.ts, src/core/connector/connectorTools.ts, docs/helper/fork_admin-controls.md

## Checked against upstream

Upstream's connected programs change settings only through the first mate, on cited words.

## For the merge

Keep. A new action that a program must never run belongs in `adminRefusal`.
