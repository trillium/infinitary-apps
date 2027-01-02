import { join } from "node:path";
import { FolderBusyError, lockFolder } from "@core/helper/lock";
import type { HostBrowserOpen } from "@core/host";
import { KEPT_PARTITION_FOLDER } from "@core/keptProfiles";
import { KEPT_PARTITION } from "@shared/taskBrowser";
import { app, type Session, session } from "electron";

/**
 * The kept browser profiles of this computer where crew hosts run beside the
 * app (docs/helper/fork_crew-host.md, "Folders"): the folders the app's own
 * already are, so a site signed in to once stays signed in wherever the next
 * task's browser opens. An engine opens a profile in one process at a time, so
 * the first process that needs one locks them until it ends, and a browser in
 * another runs without kept sites meanwhile. With no crew host the app alone
 * uses them and nothing is locked.
 */
let shared: { dataDir: string; own: boolean } | undefined;
let taken = false;

/** `own`: this process's Chromium already works from `dataDir`, so its partition is that folder. */
export function shareKeptProfile(dataDir: string, own: boolean): void {
  shared = { dataDir, own };
}

/** Whether this process may open a kept profile now. */
function mayOpenKept(): boolean {
  if (!shared || taken) return true;
  try {
    lockFolder(join(shared.dataDir, "task-browser-kept-use"));
    taken = true;
  } catch (error) {
    if (!(error instanceof FolderBusyError)) throw error;
  }
  return taken;
}

/** The folder each installed browser's kept profile is under. */
export const keptProfilesDir = (): string => shared?.dataDir ?? app.getPath("userData");

/** The built-in engine's kept profile, only ever asked once `mayOpenKept`. */
function keptProfile(): Session {
  if (!mayOpenKept()) throw new Error("Another program of this app has the kept profile open.");
  return shared && !shared.own
    ? session.fromPath(join(shared.dataDir, KEPT_PARTITION_FOLDER))
    : session.fromPartition(KEPT_PARTITION);
}

/** Electron's own sessions, with the kept partition opened where it is on this computer. */
export const electronSession = {
  fromPartition: (partition: string): Session =>
    partition === KEPT_PARTITION ? keptProfile() : session.fromPartition(partition),
};

/** What to open, without kept sites while another process has their profile open. */
export function keptWhereFree(input: HostBrowserOpen): HostBrowserOpen {
  if (!input.kept || mayOpenKept()) return input;
  const { kept: _, ...fresh } = input;
  return fresh;
}
