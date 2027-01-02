# Cursorless hats row: each phone's own

Each iPhone and iPad keeps its own Cursorless row in its own preferences under `phone-hats`, as JSON in the shape of `settings.hats` (`docs/hats.md`, "On the iPhone").
A phone with no such row starts it from the computer's, once, so an updated phone draws the hats it drew before and nothing migrates.
The computer's `settings.hats` row is untouched, and a computer still answers a phone from before the split, which reads and saves that row as it did.
An older phone build put back over a newer one ignores `phone-hats` and follows the computer's row again.
