# Snooze a card until a time

- Status: kept (compared with upstream release v0.8.20 205dcebba, upstream main a5f3b9c006 and release v0.8.19 ac237236f)
- Commits: `45b4e654f` `015b479bf` `c9c2a012c` none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/shared/cardSnooze.ts` `tests/e2e/card-snooze.spec.ts`

## What

Option-Command-S (`cards.snooze`, Ctrl+Alt+S on Linux and Windows) opens a menu of times over a card's minus: 1 hour, Tonight at 9:00 PM (offered from 4:00 AM until 8:00 PM) and Tomorrow at 8:00 AM; holding or right-clicking the minus opens it too, and 1 to 3 pick. `cards.snooze-hour`, `cards.snooze-tonight` and `cards.snooze-tomorrow` take a time with no menu, and `infinitary-axi card act <id> snooze [--until 1h|tonight|tomorrow|<time>]` does the same from a terminal. A snoozed card is put aside with a return time (`cards.snoozed_until`, `CardService.snooze`): it waits in the list's put-aside group, in command search and in Tasks marked Snoozed until its time, and `releaseSnoozed` brings it back on top as a new card when due, at boot too. A window whose home does not list `card-snooze` offers no Snooze.

The iPhone and iPad app snoozes too: a hold on a card's minus (and its thread's minus) or Shift-Command-S from a hardware keyboard opens the same three times, offered in the phone's time zone from times generated from `src/shared/cardSnooze.ts`; Tasks rows and the record's Cards tab say Snoozed until, and a tap brings the card back. A computer without the channel shows no Snooze. The Android app waits on FORK-1183.

## Why

Put aside keeps a card off the stack until the captain brings it back by hand; a card that matters only later needs to come back on its own.

## Where it lives

src/shared/cardSnooze.ts, src/shared/cardPlace.ts (the `aside` place's `until`, beside upstream's `ended`), src/shared/fork_changePresses.ts (`inf:cards:snooze`, drawn put aside at the press and taken back when refused), src/core/orchestrator (cardService, cardThreadLines, cardEmit, cardRelease, cardStage `stagedVersion`, cardPlace `ownPlace`, integrationAsks), src/core/storage (cardMigrations `addCardSnooze`, cardStore, migrations, db `migrate`, cardSnoozePlaces.test.ts, quietUpdates `quietPair`, beside upstream's `newsBetween`), src/shared/cards.ts (the availability cause `snooze`), src/core/notifications.ts, src/core/axi/captainCommands.ts, src/core/connection/cardCompatibility.ts, src/shared/homeTakes.ts (`homeCardReads`), src/panels/now (the Tasks rows), src/renderer/src/app (stage/SnoozeMenu, stage/CardList, cardActions, shellCommands, commandRefusals, cardSearchRows, snoozeWords), src/renderer/src/design/cards/CardSize.tsx, docs/card-threads.md ("Snooze"), docs/keyboard.md, docs/saved-data-compatibility.md ("Snoozed cards"), docs/axi-commands.md, the docs site's cards-and-decisions and keyboard pages, and tests/e2e/card-snooze.spec.ts

## Checked against upstream

Upstream release v0.8.20, main a5f3b9c006 and v0.8.19 have no snooze of any kind (git grep -i snooze over the whole tree finds nothing). Upstream's quiet revisions (d7131b16c, INF-11335) read an update that asks what the update before it asked, with only the app's lines between, as seen when the captain saw the one before. Upstream's commits since the recorded sync point split cardStore.ts (3aec58673) and migrations.ts (bececb30b) along their owners, bececb30b moving `addPluginKind` into schemaMigrations.ts, and add seven migrations after `conversations_json`: `addQuietLookFacts`, `addTaskTimeTotals`, `addCardWriterColumns`, the `short_title` column, the `plugins.registry` column, the `captain_asks.spoken` column and `addCardLinks`.

## Moved at v0.8.22

Upstream v0.8.22 gives ⌥⌘S to showing and hiding personal details (`private.toggle`), so Snooze card is ⌥⌘Y (Ctrl+Alt+Y on Linux and Windows) from this take on.

## For the merge

Keep. It includes a saved-data migration: migrations are recorded by their place in `MIGRATIONS`, so keep `addCardSnooze` at the place fork homes already recorded, right after `conversations_json`, and put upstream's newer migrations after it. Move the snooze code in cardStore.ts and migrations.ts into whichever of upstream's split files now owns it. The fork uses upstream's `addPluginKind` in schemaMigrations.ts and has no copy of its own: `PLUGIN_KIND_MIGRATION_VERSION` in db.ts is `MIGRATIONS.indexOf(addPluginKind) + 1`, so db.ts and `MIGRATIONS` must import the same function, or it reads 0. See docs/saved-data-compatibility.md ("Snoozed cards"). Upstream's 0.8.20 gives Shift-Command-S to `cards.share` (INF-15064), so Snooze card takes Option-Command-S; keep Share on upstream's key and Snooze off it. A return at its time asks what the captain saw before the snooze, so upstream's quiet revisions would read it as seen, which also withdraws its phone push as read (`withdrawable` in phonePush.ts): `releaseSnoozed` writes its availability with the cause `snooze`, and `QuietUpdates.quietPair` never counts that update as quiet. Keep that check when upstream edits quietUpdates.ts. The rule that a snoozed card comes back when due whoever writes, and the clearing of `snoozedUntil` in `backAtTurnEnd`, sit in upstream's cardThreadLines.ts.

A home a fork build from before card snooze last opened recorded the quiet look and the task time totals at snooze's place and the one after it, so `migrate` skips `addCardSnooze` there. Every full open therefore calls `addCardSnooze` after the list has run (`migrate` in src/core/storage/db.ts), and src/core/storage/cardSnoozePlaces.test.ts opens a home with that record. Keep that call when upstream edits `migrate`.
