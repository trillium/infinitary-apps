# The log names each function that took long, from a length the person sets

The person asked for the app's log to say which function was called and how long it took to return, across the whole app, so that nobody has to look for a slow spot.
The build times every function and the host writes the lines, so the first mate is told no rule.

What the first mate is now told:

- `app_change` has one more line, `slow-calls`, the setting Log slow calls in Settings → General, 16 ms by default, which it sets to another length or to none when asked. The line says where the log is.

Homes: the line is the action catalog's (`src/shared/fork_slowCallActions.ts`).
The first mate's fixed context grows by nothing: the catalog is read through `app_state`.
