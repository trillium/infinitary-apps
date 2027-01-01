import { WORK_CHILD } from "./workCommand";

/**
 * The `work` starts that are no work mode: one of a run's helpers
 * (./workChild.ts) and a crew host (./fork_crewHost.ts). Both are `work`
 * starts so that a Mac's launcher runs them from the background file
 * (scripts/mac-app-launcher.m), where macOS never hands them a click. Each
 * module loads only in the process that is one.
 */

/** The word after `work` that starts a crew host, `<app> work crew-host <folder>`. */
export const CREW_HOST = "crew-host";

export function isBesideWork(words: readonly string[]): boolean {
  return words[0] === WORK_CHILD || words[0] === CREW_HOST;
}

export async function startBesideWork(words: readonly string[], mainDir: string): Promise<void> {
  if (words[0] === CREW_HOST) {
    const { runCrewHost } = await import("./fork_crewHost");
    runCrewHost(words[1], mainDir);
    return;
  }
  const { runWorkChild } = await import("./workChild");
  await runWorkChild(words.slice(1), mainDir);
}
