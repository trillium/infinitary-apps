# The Claude token pool keeps its tokens in Secrets

An entry of the Secrets view may carry the new `consumer` value `claude-token-pool`, for a setup token the Claude token pool keeps.
A view from before reads an unknown consumer as none and shows such an entry as kept for a sign-in, with Manage in Integrations (`VIEW_OPEN_LISTS`).
A home without this change sends no such entry.
