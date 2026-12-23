import { lstat, rm } from "node:fs/promises";

/**
 * Removes the captain's own copy of a file a window sent to the first mate's
 * computer as bytes. A link, a folder or another user's file is never removed.
 * The preload derives the path from a File the person handed to the window.
 */
export async function removeDroppedFile(path: string, owner = process.getuid?.()): Promise<void> {
  const info = await lstat(path).catch(() => undefined);
  if (!info?.isFile() || (owner !== undefined && info.uid !== owner))
    throw new Error("This file could not be removed. Delete it yourself.");
  await rm(path);
}
