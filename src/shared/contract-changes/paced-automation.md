An automation rule may carry the optional `paced`: the captain lets that every-N-minutes rule set its own interval from its runs, between 15 minutes and 4 hours.
`inf:automation:save` may carry it too, as a boolean: absent keeps what the rule had, `true` turns it on and `false` turns it off.
An older side drops it: the rule reads as an ordinary every-N-minutes rule at its current interval, and a save from it keeps the rule's pacing.
