import type { FileHandle } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Writes that do not wait for the drive, for a conversation a crew host holds
 * on this computer (docs/helper/fork_crew-host.md). The synced writes of a
 * conversation on another computer outlive a power loss there while the home
 * goes on. Here a power loss ends both sides at once and the conversation
 * begins a new stay, so nothing is left that could read a number twice; either
 * process ending alone loses nothing the system has taken. A streaming
 * crewmate would otherwise ask the drive for a full flush per event.
 */
const plainFolders = new Set<string>();

/** Writes every `AwayFile` in `dir` plainly from now on; answers how to stop. */
export function writePlainly(dir: string): () => void {
  plainFolders.add(dir);
  return () => plainFolders.delete(dir);
}

/** `handle` as `AwayFile` hands it out: its sync asks nothing of the drive in a plain folder. */
export function plainIn(file: string, handle: FileHandle): FileHandle {
  return plainFolders.has(dirname(file)) ? Object.assign(handle, { sync: async () => {} }) : handle;
}
