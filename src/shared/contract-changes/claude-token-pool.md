# The Claude token pool keeps its tokens in Secrets

An entry of the Secrets view may carry the new optional field `claudeToken`, for a setup token the Claude token pool keeps.
A view from before ignores the field and shows such an entry as an app sign-in kept hidden, with no Replace or Forget.
The view's `consumer` set is unchanged, so a home without this change and a view without it read each other as before.
