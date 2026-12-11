import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";
import {
  TRAIL_EXPORT_MAX_RECORDS,
  type TrailRecord,
  trailRecordSchema,
} from "@shared/interactionTrail";

/**
 * How large a trail file grows before it moves aside: the file and the one
 * before it stay on disk, so a trail never takes more than twice this.
 */
export const TRAIL_LOG_MAX_BYTES = 2 * 1024 * 1024;

/** Where a trail file moves aside to: `trail.jsonl` becomes `trail.old.jsonl`. */
export function trailLogAside(path: string): string {
  return path.endsWith(".jsonl") ? `${path.slice(0, -".jsonl".length)}.old.jsonl` : `${path}.old`;
}

/**
 * One side's interaction trail (docs/interaction-trail.md): one JSON record
 * per line in the app's `logs` folder. The window's and the app's records
 * go in `AppPaths.trailLogPath`, written only by the app's trail
 * (`src/main/ipc/trail.ts`); the home's in `AppPaths.homeTrailLogPath`,
 * written only by the home's connection. A record is appended at once, so
 * nothing is left to write when the app quits; one that cannot be written
 * is dropped, since the trail never stops a press.
 */
export class TrailLog {
  /** What the file holds now, read once from disk and counted after. */
  private size: number | null = null;

  constructor(readonly path: string) {}

  write(record: TrailRecord): void {
    try {
      this.append(`${JSON.stringify(record)}\n`);
    } catch {}
  }

  private append(text: string): void {
    this.size ??= sizeOf(this.path);
    try {
      appendFileSync(this.path, text, { mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // Only the log's own folder is made: a data folder that is gone stays gone.
      mkdirSync(dirname(this.path), { mode: 0o700 });
      appendFileSync(this.path, text, { mode: 0o600 });
    }
    this.size += Buffer.byteLength(text);
    if (this.size <= TRAIL_LOG_MAX_BYTES) return;
    renameSync(this.path, trailLogAside(this.path));
    this.size = 0;
  }
}

/**
 * The records of one trail written at or after `since` (ms since the
 * epoch), the moved-aside file's first, oldest first, at most
 * `TRAIL_EXPORT_MAX_RECORDS` of the newest. A line that is not a record,
 * such as one cut short by a full disk, is skipped.
 */
export function readTrail(path: string, since: number): TrailRecord[] {
  const records: TrailRecord[] = [];
  for (const file of [trailLogAside(path), path]) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const record = trailRecordSchema.safeParse(parsed);
      if (record.success && record.data.at >= since) records.push(record.data);
    }
  }
  return records.slice(-TRAIL_EXPORT_MAX_RECORDS);
}

/**
 * Records with this computer's home folder written as `~` wherever a
 * message or a stack names it, so an export attached to an issue does not
 * carry the person's account name.
 */
export function withoutHomeFolder(records: TrailRecord[], home: string): TrailRecord[] {
  if (home.length < 2) return records;
  const plain = (value: unknown): unknown => {
    if (typeof value === "string") return value.split(home).join("~");
    if (Array.isArray(value)) return value.map(plain);
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]));
    return value;
  };
  return records.map((record) => plain(record) as TrailRecord);
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}
