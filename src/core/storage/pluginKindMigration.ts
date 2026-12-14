import { addColumn } from "./addColumn";
import type { AppDatabase } from "./db";

/** A plugin's kind: every plugin saved before it is a panel. */
export function addPluginKind(db: AppDatabase): void {
  // i18n-exempt: a SQL column definition, a stored value never shown to a person.
  addColumn(db, "plugins", "kind", "TEXT NOT NULL DEFAULT 'panel'");
}
