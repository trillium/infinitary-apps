# Empty-box hats

The empty-box hats' switch and its two answers,
`emptyBoxes`,
`noHintBox` and `hatWrites`,
live in a settings row of their own,
`hats-empty-boxes`,
beside the `hats` row (`SettingsStore.getHats` and `setHats`).
An older build reads `hats` strictly, so they never go in it; that build ignores the new row and draws no hats on empty boxes.
A hats row written without one of them, as a view from before them writes one, keeps that one's saved value; no value means on, `name` and `every-box`.
