# The captain's typed words run upstream v0.8.18's three new consent buttons

Bringing fork main's later commits onto the v0.8.18 build met three Settings and task buttons that upstream added as a consent click: the Hooks row, a started task's Switch model, and the Image generation list.
FORK-737's approved plan makes every consent and destructive button the captain's words may press a `yours` catalog line, and its ledger says a channel upstream adds to that list takes a line here, so each takes one.

What the first mate is now told:

- `app_state` lists three more lines. `hooks-change` changes the Hooks row as its buttons do: the switch, Turn on and off for one hook, adding a hook (off until turned on) and removing one written in Settings. Every change reads back first and runs only on a later typed yes; turning one on names the command the hook runs whole, when it runs and the files it keeps a copy of. `task-switch-model` switches a started task's model or Difficulty level as the task record's Switch model does, `"now"` as its Switch now and `null` as its Keep. `image-generation-set` turns a picture service on or off as the Image generation list does.
- The `hooks` line, which offered only Settings, now says to cite the captain's own typed words on `hooks-change`, which reads back what will run first, and to offer Settings otherwise.
- The local yes's answer and end stay outside on the window ground: no command reaches them (`PERSON_HERE_CHANNELS`), so no line runs them.

Homes: the lines and their texts are the catalog's (`src/shared/wordsSettingsActions.ts`, `src/shared/crewActionsActions.ts`) and arrive through `app_state`; the readback is the host's in words.
`app_change`'s description is unchanged; its action list gains the three names, a few dozen characters of the fixed context.

Served sentences altered (`node scripts/served-sentences.ts`): none in the prompt or the tools. The `hooks` line's text, which `app_state` serves, changes its last sentence:

- Before: "Offer this line when the captain asks to turn one on or off: app_change offers one card whose button opens Settings → General, where only their click turns a hook on."
- After: "When the captain's own typed words ask to turn one on or off, add one or remove one, cite them on hooks-change, which reads back what will run first; otherwise offer this line: app_change offers one card whose button opens Settings → General." (altered: their words now run it after a readback)
