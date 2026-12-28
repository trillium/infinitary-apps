import { expect, it } from "vitest";
import { columnNames, tmpUserData } from "../../../tests/helpers/migrations";
import { CardStore } from "./cardStore";
import { CARD_SNOOZE_MIGRATION_VERSION, openDatabase } from "./db";
import { addQuietLookFacts } from "./quietLookMigration";
import { addTaskTimeTotals } from "./taskTimeMigration";

// The fork's 0.8.18-line builds from before card snooze ran the quiet look and the task time
// totals as the two migrations at card snooze's place and the one after it, and recorded them
// by those numbers (docs/saved-data-compatibility.md, "Snoozed cards").
it("gives a home those builds last opened its cards' snooze column, so a card can still be saved", () => {
  const dir = tmpUserData();
  const older = openDatabase(dir, CARD_SNOOZE_MIGRATION_VERSION - 1);
  addQuietLookFacts(older);
  addTaskTimeTotals(older);
  const recorded = older.prepare("INSERT INTO schema_migrations (version) VALUES (?)");
  recorded.run(CARD_SNOOZE_MIGRATION_VERSION);
  recorded.run(CARD_SNOOZE_MIGRATION_VERSION + 1);
  older
    .prepare(
      `INSERT INTO cards (id, task_id, kind, author, priority, title, meta, body, actions_json, status, created_at)
       VALUES ('card-old', 't1', 'card', 'crewmate', 30, 'Before', 'crewmate', '<p>Old.</p>', '[]', 'ready', 1)`,
    )
    .run();
  older.close();

  const upgraded = openDatabase(dir);
  expect(columnNames(upgraded, "cards")).toContain("snoozed_until");
  const store = new CardStore(upgraded);
  const old = store.get("card-old");
  if (!old) throw new Error("The older card is missing after the upgrade");
  store.upsert({ ...old, minimized: true, snoozedUntil: 1_800_000_000_000 });
  expect(store.get("card-old")).toMatchObject({ minimized: true, snoozedUntil: 1_800_000_000_000 });
  upgraded.close();
});
