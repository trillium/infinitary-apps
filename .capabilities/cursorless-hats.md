# Cursorless hats over the window's words

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `9887c66f5` `885b8c99d` `81818cfbd` `7f5eb43bf` `09ce670eb` `5eb8b550c` `dd4b59059` `fe3790650` `2d300261c` `8bdf0c796` `e3b2ae19c` `e555b216f`
- Upstream change: none
- Present in the tree: `src/shared/hats.ts` `src/renderer/src/hats/` `docs/hats.md` `tests/e2e/cursorless-hats.spec.ts` `tests/e2e/hats-view.spec.ts` `src/shared/plugins/frameHatsScript.ts` `tests/e2e/cursorless-frame-hats.spec.ts`

## What

Settings → Keyboard has a Cursorless group that ships on: a switch, Show hats at start, hat colors, shapes, size and height, and word separators, copied from VS Code's Cursorless settings. A hat sits over one letter of each visible word of the window, placed by Cursorless's own allocator (vendored at a pinned commit in `src/renderer/src/cursorless/`); in Settings only what a person can press or pick wears one, such as a tab, a button or a theme tile, and a row's title or description wears none. Line height for hats, on by default, spaces the lines of the window and of the card and panel pages apart while hats show so each hat sits above its word rather than over the line above, a page through the bridge's `hats-read` and `hats-space` messages; it is part of the look (`hatsLineHeight`, the `hats-line-height` row, written only while off), turned from its switch, the `hats.line-height` command or the first mate's `hats-line-height` line. `hats.toggle` hides or shows hats and leaves Cursorless on; `hats.take` starts hat mode, where keys take, copy, bring, follow, chuck and change a word, chuck and change only in the message box. The row is saved as `settings.hats`, and word separators as their own row, `settings.cursorlessEngine`, which the window hands to its copy of the engine as its configuration; a window joined to another computer's first mate reads and saves that first mate's row, saying to update there when the first mate does not list `hats-settings`.

## Why

A person who works by voice or keys needs to name any word on the screen without a mouse, as Cursorless does in VS Code.

## Where it lives

src/shared/hats.ts, src/shared/cursorlessEngine.ts (word separators), src/core/storage/settingsStore.ts (the hats row and the separators row), src/shared/hatsActions.ts (the first mate's lines), src/main/view/hatsRequests.ts (the view's hats requests, refused to a home without the hats row or without hat stability) with src/main/view/viewBackend.ts calling it and refusing the separators requests, src/renderer/src/hats (overlay, targets, allocator adapter, hat mode, actions, state), src/renderer/src/settings/CursorlessRows.tsx, src/shared/settingsPlaces.ts (the Cursorless rows' places, which Find a setting and a card's Settings button land on, and the `cursorless-` family for the number rows), src/renderer/src/hats/hatsLineHeight.ts with hats.css (line height for hats) and `hatsSpace` in src/shared/plugins/frameHatsScript.ts (the same spacing on a card's or a panel's page), src/renderer/src/design/core/ComposerField.tsx (a draft measured again when the spacing's mark changes), the `data-hats-only-controls` mark on both roots of src/renderer/src/settings/SettingsScreen.tsx and on src/renderer/src/app/TopBar.tsx while Settings shows (hats only on what can be pressed or picked there), src/renderer/src/app (store reread, commandRefusals, shellCommands), docs/hats.md, docs/keyboard.md, the catalog words in every language (the words of Line height for hats, word separators and Hat stability English only, listed in `.capabilities/english-only/messages.txt`), tests/e2e/hatsOff.ts (the test launcher saves the row off), tests/browser/hats-settings.test.tsx, tests/browser/hats-line-height.test.tsx, tests/browser/hats-line-height-draft.test.tsx (a draft box's hats as the spacing changes, drawn against the shared fake bridge over a fresh home), tests/browser/cursorless-engine-settings.test.tsx, src/core/core.settingsParity.forkSwitches.test.ts, and tests/e2e/cursorless-hats.spec.ts with tests/e2e/hats-view.spec.ts.

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no Cursorless support of any kind (git grep -i cursorless over the whole tree finds nothing outside the fork's files).

## For the merge

Keep. Upstream asks every Settings row for a place, and the Cursorless rows, Line height for hats, word separators and Hat stability among them, have theirs in `src/shared/settingsPlaces.ts`, the number rows as the `cursorless-` family, which `tests/settings-place-coverage.test.ts` holds against the rows Settings draws. Regenerate the phone contract and `docs/contract.json` after the merge.

Hats also sit over the words inside a card's frame through the frame bridge's `hats-*` messages, a hat's line is a paragraph, bullet or table row, and chuck and change work in Annotate's note box and in a card's text boxes, never in a secret box; Talon commands act on a card's words the same way through the page's bridge, including caret placement and flash. The rectangles the page answers for a flash or a highlight count the scroll of the text box the word is in, as the place of its hat does (`hatsMirror` in src/shared/plugins/frameHatsScript.ts).

Upstream's message box scrolls its caret into view after an edit of its own (src/renderer/src/design/core/composerCaret.ts), so the stand-in field in src/renderer/src/hats/hatActions.test.ts has an `ownerDocument`.

The refusals of the Cursorless settings requests live in src/main/view/hatsRequests.ts, which src/main/view/viewBackend.ts calls, so that upstream file stays under 1,800 lines after the merge of upstream's v0.8.20.

A take, pre or post on the read-only words of the shown card's body starts the card's own visual mode or cursor, behind Settings → Keyboard → Cursorless uses the card cursor (on by default, English-only words, the `cursorless-card-cursor` row): `src/renderer/src/hats/cardTake.ts`, `armCardTake` in `src/renderer/src/cards/cardVisual.ts` and `hatsMark` in `src/shared/plugins/frameHatsScript.ts`. Upstream's `cardVisual.ts` carries the one hook, `armCardTake`; keep it at the merge, and repin the bridge hash and regenerate the phone hosts. `hatsMark` calls the private names of upstream's `frameVisualScript.ts` (`visualWords`, `visualIndex`, `visualHas`, `cursorDraw`, `visualDraw`, `visual`, `annotation`, `paintAnnotations`), which an upstream rename breaks only at run time, so check them at each merge.

Hats rank from the cursor: a focused text box's caret, with that box's words first while it shows any of them, as Cursorless ranks from the editor with focus, so the words being typed keep their hats when a panel's words get hats a moment later (`tests/browser/hats-focused-box.test.ts`); the cursor a focused card's or panel's page reports in `hats-lines`, or the window's selection. A Hat stability row (VS Code's `cursorless.experimental.hatStability`) picks greedy, balanced or stable, greedy by default, kept in its own `settings.hats-stability` row so an older build still reads `settings.hats`; the `hats-stability` contract change keeps the field from older views and first mates.

Cursorless's actions also run Infinitary's: follow, scout all, reference, define, type deaf, inspect, quick fix, hover, fold and unfold run window commands on the card or task under the hat, comment opens Annotate with the caret in the note box (refused in words where Annotate cannot reach), every action has a command id (`src/shared/uiActions.ts`, checked against the contract by `uiActions.test.ts`), and refusals show in the hat status line (`docs/talon-door.md`, `docs/hats.md`).

In a one-line text box scrolled sideways, the window's or a card's, each hat, flash and highlight sits on the word it names, since the hidden copy that measures a box's words is placed as the box is scrolled (`tests/browser/hats-sideways-box.test.ts`).

The window's lines, with a card page's lines among them, run in reading order a row at a time: lines whose first words' middles sit less than half the smaller font size apart share a row, read along the window's direction, so a card thread's speaker mark comes before its message in a take, a copy or a highlight (`inReadingOrder` in src/renderer/src/hats/hatTargets.ts, `tests/browser/cursorless-door-thread.test.tsx`).
