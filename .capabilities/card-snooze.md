# Snooze a card until a time

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `45b4e654f` `4ca5797f0` `3cba04bef` `015b479bf`
- Upstream change: none
- Present in the tree: `src/shared/cardSnooze.ts` `tests/e2e/card-snooze.spec.ts`

## What

Shift-Command-S (`cards.snooze`) opens a menu of times over a card's minus: 1 hour, Tonight at 9:00 PM (offered from 4:00 AM until 8:00 PM) and Tomorrow at 8:00 AM; holding or right-clicking the minus opens it too, and 1 to 3 pick. `cards.snooze-hour`, `cards.snooze-tonight` and `cards.snooze-tomorrow` take a time with no menu, and `infinitary-axi card act <id> snooze [--until 1h|tonight|tomorrow|<time>]` does the same from a terminal. A snoozed card is put aside with a return time (`cards.snoozed_until`, `CardService.snooze`): it waits in the list's put-aside group, in command search and in Tasks marked Snoozed until its time, and `releaseSnoozed` brings it back on top as a new card when due, at boot too. A window whose home does not list `card-snooze` offers no Snooze.

## Why

Put aside keeps a card off the stack until the captain brings it back by hand; a card that matters only later needs to come back on its own.

## Where it lives

src/shared/cardSnooze.ts, src/core/orchestrator (cardService, cardEmit, cardRelease, stackHold, integrationAsks), src/core/storage (cardMigrations `addCardSnooze`, cardStore, migrations, db), src/core/notifications.ts, src/core/axi/captainCommands.ts, src/core/connection/cardCompatibility.ts, src/main/view/homeCardReads.ts, src/panels/now (the Tasks rows), src/renderer/src/app (stage/SnoozeMenu, stage/CardList, cardActions, shellCommands, commandRefusals, cardSearchRows, snoozeWords), src/renderer/src/design/cards/CardSize.tsx, docs/card-threads.md ("Snooze"), docs/keyboard.md, docs/saved-data-compatibility.md ("Snoozed cards"), docs/axi-commands.md, the docs site's cards-and-decisions and keyboard pages, and tests/e2e/card-snooze.spec.ts

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no snooze of any kind (git grep -i snooze over the whole tree finds nothing). Upstream's commits since the recorded sync point split cardStore.ts (3aec58673) and migrations.ts (bececb30b) along their owners, bececb30b moving `addPluginKind` into schemaMigrations.ts, and add two migrations after `conversations_json` (`addQuietLookFacts`, `addTaskTimeTotals`). Upstream v0.8.18 also adds quiet updates (`QuietUpdates` in src/core/storage/quietUpdates.ts): an update that asks what the one before it asked, with no thread lines between, reads as seen when any update of its run was seen.

## For the merge

Keep. It includes a saved-data migration, and migrations are recorded by their place in `MIGRATIONS`. The fork's home ran upstream v0.8.18's two newer migrations (`addQuietLookFacts`, `addTaskTimeTotals`) at their places right after `conversations_json` before any build with Snooze ran there, so bringing Snooze onto upstream v0.8.18 put `addCardSnooze` after them; never move it before them. A data folder a fork main build from before that merge ran would hold Snooze at upstream's first place, and no fork home ran one. The merge took upstream's `addPluginKind` in schemaMigrations.ts and deleted src/core/storage/pluginKindMigration.ts: `PLUGIN_KIND_MIGRATION_VERSION` in db.ts is `MIGRATIONS.indexOf(addPluginKind) + 1`, so db.ts and `MIGRATIONS` must import the same function, or it reads 0. A snoozed card's return re-releases the same offer with no lines between, so upstream's quiet reading would count it as already seen; 4ca5797f0 writes that return with the availability cause `snoozed`, which `QuietUpdates` never continues a run across. Keep that cause and that check while upstream has quiet updates. Snooze's default ⇧⌘S is the key upstream's src/renderer/src/settings/keyboardLayers.test.ts saves Open Settings on as an unrelated command, so the keymap refused it. Fork main's 015b479bf moves that case to ⇧⌘K and first checks, with the save's own clash rule (`clashesWith`), that no default command holds it; the merge took it in place of this branch's earlier move to ⇧⌘Y (3cba04bef). Take upstream's key back when it is one the fork's defaults leave free. See docs/saved-data-compatibility.md ("Snoozed cards").
