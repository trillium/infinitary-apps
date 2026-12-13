import { addColumn } from "./addColumn";
import type { AppDatabase } from "./db";

/** A plugin's kind: every plugin saved before it is a panel. */
export function addPluginKind(db: AppDatabase): void {
  addColumn(db, "plugins", "kind", "TEXT NOT NULL DEFAULT 'panel'");
}
