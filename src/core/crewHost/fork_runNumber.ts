import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { writePrivate } from "../devices/identity";

/**
 * The run number (docs/helper/fork_crew-host.md): which start of the app on
 * this data folder is speaking. Each start takes the next number from the
 * file beside the record, under the data folder's own lock, and says it to
 * every crew host; a host answers only the highest it has heard, so an app
 * that was replaced but is not gone yet can order nothing any more.
 */
export const RUN_NUMBER_FILE = "run-number.json";

const fileSchema = z.strictObject({
  version: z.literal(1),
  run: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

async function lastRun(dataDir: string): Promise<number> {
  try {
    return fileSchema.parse(JSON.parse(await readFile(join(dataDir, RUN_NUMBER_FILE), "utf8"))).run;
  } catch {
    return 0;
  }
}

/**
 * Takes this start's number and keeps it. `heard` is the highest number each
 * host here has heard: with the file lost or unreadable, a count begun again
 * from 1 would be refused by every one of them.
 */
export async function takeRunNumber(dataDir: string, heard: readonly number[]): Promise<number> {
  const run = Math.max(await lastRun(dataDir), ...heard) + 1;
  writePrivate(join(dataDir, RUN_NUMBER_FILE), `${JSON.stringify({ version: 1, run })}\n`);
  return run;
}
