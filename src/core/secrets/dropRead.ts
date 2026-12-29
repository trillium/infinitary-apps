import { constants, type Stats } from "node:fs";
import { open, stat } from "node:fs/promises";
import type { WaitingSecretAsk } from "./asks";
import { templateNames } from "./askTemplate";
import { BRING_VALUE_MAX_BYTES, judged, readLines, readValue, zeroFill } from "./bringReaders";

/** The largest file taken, in bytes. */
export const DROP_FILE_MAX_BYTES = 8 * 1024 * 1024;
/** How long a file's size and time must hold before it is read. */
export const DROP_SETTLE_MS = 300;

/** A name a file still being written or made by an editor goes by. */
export function partialName(name: string): boolean {
  return (
    name.startsWith(".") ||
    name.endsWith("~") ||
    /\.(download|crdownload|part|partial|tmp)$/i.test(name)
  );
}

export type DropRefusal =
  | "link"
  | "not-a-file"
  | "other-owner"
  | "too-large"
  | "not-text"
  | "empty"
  | "gone"
  | "changed";

/**
 * A dropped file's bytes. It waits until size and time hold, opens with no
 * follow, refuses a link, a folder or a file another user owns, and reads it
 * whole. The caller zero-fills the bytes.
 */
export async function readDropFile(
  path: string,
  options: { owner?: number; settle?: (ms: number) => Promise<void> } = {},
): Promise<Buffer | { refused: DropRefusal }> {
  const settle = options.settle ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const first = await stat(path).catch(() => undefined);
  if (!first) return { refused: "gone" };
  await settle(DROP_SETTLE_MS);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    // O_NOFOLLOW refuses a link as the last part of the path.
    const opened = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === "ELOOP") return "link" as const;
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "gone" as const;
      return "not-a-file" as const;
    });
    if (typeof opened === "string") return { refused: opened };
    handle = opened;
    const now: Stats = await handle.stat();
    if (!now.isFile()) return { refused: "not-a-file" };
    const uid = options.owner ?? process.getuid?.();
    if (uid !== undefined && now.uid !== uid) return { refused: "other-owner" };
    if (now.size > DROP_FILE_MAX_BYTES) return { refused: "too-large" };
    if (now.size !== first.size || now.mtimeMs !== first.mtimeMs) return { refused: "changed" };
    const bytes = Buffer.alloc(now.size);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await handle.read(bytes, read, bytes.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    if (read !== bytes.length) {
      bytes.fill(0);
      return { refused: "changed" };
    }
    return bytes;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** A pattern like `AuthKey_*.p8` as a test of a file's base name. */
export function matchesMark(pattern: string, name: string): boolean {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${source}$`).test(name);
}

export type DropValues =
  | { values: Map<string, Buffer>; extra: string[] }
  | { refused: "not-text" | "empty" | "nothing" | "which" };

/**
 * What a file holds for an ask's fields. A file naming any waiting secret is
 * read as `NAME=value` lines (the first mate's template uses each name's
 * `.env` form); anything else is the whole value of the one waiting file
 * secret, or of the one waiting secret (`held` ones are not waiting). Names the ask does not wait for are
 * left out and listed in `extra`, which the caller refuses without keeping.
 */
export function dropValues(
  bytes: Buffer,
  base: string,
  fields: readonly WaitingSecretAsk["fields"][number][],
  held: ReadonlySet<string> = new Set(),
): DropValues {
  const lines = readLines(bytes);
  const own = templateNames(fields);
  const names = new Map(fields.map((field) => [own.get(field.id) ?? "", field]));
  const named = [...lines.keys()].filter((name) => names.has(name));
  const values = new Map<string, Buffer>();
  try {
    if (named.length > 0) {
      const extra: string[] = [];
      for (const [name, value] of lines) {
        const field = names.get(name);
        if (!field) {
          extra.push(name);
          continue;
        }
        if (Buffer.isBuffer(value) && value.length > 0 && value.length <= BRING_VALUE_MAX_BYTES)
          values.set(field.id, Buffer.from(value));
      }
      if (values.size === 0) return { refused: "nothing" };
      return { values, extra };
    }
    // A whole file goes to a secret still waiting; once every one is held, any may be replaced.
    const waiting = fields.filter((field) => !held.has(field.id));
    const open = waiting.length > 0 ? waiting : fields;
    const files = open.filter((field) => field.file !== undefined);
    const marked = files.filter(
      (field) => typeof field.file !== "string" || matchesMark(field.file, base),
    );
    const target = marked.length === 1 ? marked[0] : open.length === 1 ? open[0] : undefined;
    if (!target) return { refused: "which" };
    const value = target.file !== undefined ? judged(bytes) : readValue(bytes, "newline");
    if (!Buffer.isBuffer(value)) return { refused: value === "not-text" ? "not-text" : "empty" };
    values.set(target.id, Buffer.from(value));
    value.fill(0);
    return { values, extra: [] };
  } finally {
    zeroFill(lines.values());
  }
}
