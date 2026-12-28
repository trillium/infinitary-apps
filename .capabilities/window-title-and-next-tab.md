# The window title names the view, and Next tab steps the view's own tabs

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: `306854fd3` `04b2194de` `686f4b5ab` `15b8a9397` `a5bcd4be1` `a575e74bd` `0ba64f524` `ac03e7314` `48124a26a`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/renderer/src/app/windowTitle.ts` `src/renderer/src/app/areaTabs.ts` `src/renderer/src/settings/ViewFollowRows.tsx` `src/shared/viewFollowActions.ts` `docs/view-follow.md` `tests/e2e/view-title-tabs.spec.ts`

## What

The window's title names the view and tab the keyboard is in, such as `Infinitary - Conversation - Cards`, `Infinitary - Stack - Timeline` or `Infinitary - Settings - Keyboard`; with views side by side it names the keyboard's column. Next tab and Previous tab step the conversation's Everything and Cards and the Settings tabs where the keyboard is in them, going round at either end, and a task card's own tabs everywhere else as before; command search offers them exactly where they move. Settings, Keyboard, "Window title names the view" and "Next tab follows the view" turn each off; both are on by default, and the first mate turns each on or off when asked.

## Why

A voice tool such as Talon chooses its commands by the window's title and runs Next tab and Previous tab by name from command search, so the title has to change from view to view and the tab commands have to move between the tabs the person sees.

## Where it lives

src/renderer/src/app/windowTitle.ts (the title, written from `src/renderer/src/main.tsx`), src/renderer/src/app/areaTabs.ts (where the keyboard is, the lent tabs and the step), the lends in src/renderer/src/app/ConversationCard.tsx and src/renderer/src/settings/SettingsScreen.tsx, the two commands in src/renderer/src/app/shellCommands.ts and their refusals in src/renderer/src/app/commandRefusals.ts, src/renderer/src/settings/ViewFollowRows.tsx (the switches, drawn from KeyboardTab.tsx), the `window-title-names-view` and `next-tab-follows-view` appearance lines and settings rows, src/shared/contract-changes/window-title-names-view.md and next-tab-follows-view.md, docs/view-follow.md.

## Checked against upstream

Upstream v0.8.20 sets no window title past the page's own `<title>Infinitary</title>`, and its Next tab and Previous tab step only a task card's strip, refusing in the conversation and in Settings.

## For the merge

Keep. No saved-data migration: each switch is its own settings row, written only while off, and a named contract change. See docs/saved-data-compatibility.md, "The window title and Next tab following the view". Upstream files carry only hooks: the lends, the two command and refusal lines, one call in main.tsx and one row group in KeyboardTab.tsx.
