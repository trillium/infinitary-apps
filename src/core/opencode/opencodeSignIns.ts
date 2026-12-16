import { DatabaseSync } from "node:sqlite";
import { openOpencodeConnection } from "./acpWords";
import type { OpenCodeFolder } from "./opencodeIsolation";

/**
 * OpenCode 2.5.1 copies the person's `~/.local/share/opencode/auth.json` into
 * each database it creates, and no setting turns that off without moving
 * HOME or XDG_DATA_HOME, which the model's shell would inherit. A saved
 * sign-in would offer paid models and put the person's key on the requests,
 * so it is taken out of the task's own database before the program is used.
 */
export async function clearSavedSignIns(input: {
  folder: OpenCodeFolder;
  program: { command: string; args: string[] };
  env: NodeJS.ProcessEnv;
  cwd: string;
  waitMs: number;
}): Promise<void> {
  // One start and stop makes the database and runs the copy, once per database.
  const acp = openOpencodeConnection(
    { ...input.program, cwd: input.cwd, env: input.env },
    async () => ({ outcome: { outcome: "cancelled" } }),
  );
  try {
    await acp.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: "infinitary", version: "0" },
      },
      input.waitMs,
    );
  } finally {
    await acp.close();
  }
  // A database without these tables is a shape this build does not know:
  // the statements throw, and no session opens on it.
  const db = new DatabaseSync(input.folder.dbPath);
  try {
    // i18n-exempt: SQL on the program's database, never shown
    db.exec("PRAGMA secure_delete = ON");
    // i18n-exempt: SQL, never shown
    db.exec("DELETE FROM credential");
    // A `wellknown` sign-in also names a server to fetch settings from.
    // i18n-exempt: SQL, never shown
    db.exec("DELETE FROM kv WHERE key = 'wellknown:sources'");
    // i18n-exempt: SQL, never shown
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
}
