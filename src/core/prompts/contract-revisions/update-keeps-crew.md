# A Claude crewmate's conversation is kept across an update, by a switch

The person asked that an update no longer starts every Claude crewmate's conversation over: seven days on one home held 763 timeline notes of a conversation that moved because the app was updated.
The host keeps the conversation and tells the crewmate what changed, so the first mate is told no rule.

What the first mate is now told:

- `app_change` has one more line, `update-keeps-crew`, the switch in Settings → General, on by default, which it turns on or off when asked.

Homes: the line is the action catalog's (`src/shared/fork_updateKeepsCrewActions.ts`).
The first mate's fixed context grows by nothing: the catalog is read through `app_state`.
