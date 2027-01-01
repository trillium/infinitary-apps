# A paired window's call leaves a Secrets decision to the first mate's computer

A call started from a paired computer's window leaves a Secrets decision to the first mate's computer the same way,
since that store opens only on its own screen (`unlockRefusedHere`),
and nothing else:
its window opens Settings and the task's browser itself.
`inf:call:start` is answered before the dispatcher's `asAView` wrap,
so the place is typed on the call's listener (`paired`,
`pairedWindowCall` in `src/core/call/fork_callPlace.ts`) from the request's actor,
and `voiceHoldOf` reads it;
a call from the first mate's own window arms the button for the captain's yes as before.
