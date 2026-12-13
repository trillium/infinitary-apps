A card may carry the optional `snoozedUntil`, the epoch milliseconds a put-aside card returns.
The new request `inf:cards:snooze` puts an open card aside until a time, named by `{ choice, zone }` or `{ at }`.
A side without the change never sends the request and ignores the field, so its views show a snoozed card as put aside.
