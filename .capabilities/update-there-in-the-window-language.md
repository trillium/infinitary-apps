# The window asks to update an older Mac in its own language

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `124d2ab09` `163950dc6`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

When a window controls a first mate on a Mac whose Infinitary is too old to answer what it asks, Settings, command search, the first screen and a card's buttons that open Settings say "Update Infinitary on <Mac> to do this from here." in the window's own language. `updateThereWords` reads the sentence from the message catalog (`viewUpdateThere`), which holds it in every catalog language; English reads exactly as before.

## Why

The sentence was a fixed English string, so a window set to another language asked for the update in English.

## Where it lives

src/renderer/src/devices/viewWords.ts (`updateThereWords`), `viewUpdateThere` in every language's src/shared/i18n/messages/<language>/view.json, the phone message files and card and panel bundles regenerated from them, and src/renderer/src/devices/viewWords.test.tsx

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no `viewUpdateThere`; their `updateThereWords` still returns the English sentence. Upstream's one viewWords.ts commit since the recorded sync point, 56b61dc89, adds `linkCameBack` and leaves `updateThereWords` alone.

The other English sentences in viewWords.ts (the task browser's, the message box's Not sent lines and the pill's older-there line) are still English in the fork too.

## For the merge

Keep, unless upstream moves the sentence into its catalog itself; then keep upstream's message and drop `viewUpdateThere`. Regenerate the phone message files and card bundles with their scripts rather than merging them.
