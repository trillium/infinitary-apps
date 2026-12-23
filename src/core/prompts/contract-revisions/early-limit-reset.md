# A limit that reset early restarts the work it stopped, by a switch

The person asked that when an allowance reading shows a limit has reset earlier than it said, the work that limit stopped restarts by itself from then on.
The host does it, so the first mate is told no rule and gets the same `provider-back` line an ended hold already sends.

What the first mate is now told:

- `app_change` has one more line, `early-reset`, the switch in Settings → Intelligence, on by default, which it turns on or off when asked.

Homes: the line is the action catalog's (`src/shared/earlyResetActions.ts`).
The first mate's fixed context grows by nothing: the catalog is read through `app_actions`.
