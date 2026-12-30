import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Fork: what a program with admin controls moved, one line each in
 * `connector/admin-record.jsonl`. Never a sign-in value.
 */
export function adminRecord(dataDir: string, now: () => number) {
  const file = join(dataDir, "connector", "admin-record.jsonl");
  return async (line: Record<string, unknown>): Promise<void> => {
    const text = `${JSON.stringify({ at: new Date(now()).toISOString(), ...line })}\n`;
    try {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await appendFile(file, text, { mode: 0o600 });
    } catch (error) {
      console.warn("[connector] could not write the admin record", error);
    }
  };
}
