import type { HostChildSpawner } from "@core/host";
import { startHelperProcess } from "./helperProcess";

/**
 * The process task commands (`infinitary-browser-axi`) run in
 * (docs/axi-commands.md, "The command process"), as one of the main process's
 * helpers (./helperProcess.ts): axi-sdk-js writes `process.exitCode`, so it
 * never runs in the app's own process. The entry is the built `axiProcess`
 * (src/core/axi/axiProcess.ts). Its output goes to its parent alone, never
 * to the app's log: a command's arguments may hold what a crewmate types.
 */
export function createAxiProcessSpawner(entryPath: string): HostChildSpawner {
  return { spawn: () => startHelperProcess(entryPath, "Infinitary Task Command") };
}
