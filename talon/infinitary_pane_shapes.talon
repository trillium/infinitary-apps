# Saying a hat shape alone swaps the plain hats with the pane that wears it
# (docs/hats.md, "Pane shapes"). A whole phrase of one shape word only, so
# "blue fox air" stays cursorless-talon's own grammar. Off while the speak
# history overlay is open, which uses the same bare shape words.
app: infinitary
tag: user.cursorless
not tag: user.speak_history_active
-
{user.cursorless_hat_shape}: user.infinitary_swap_pane_hats(user.cursorless_hat_shape)
