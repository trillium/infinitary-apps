import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { hostPlatform } from "@core/platform";
import { app } from "electron";
import { workChildEntry } from "./workCommand";

/**
 * The app started as `<app> work child <entry>`: one of a run's helpers, a
 * built entry beside this one, run in the app's own program because its
 * parent could not start an Electron utility process (./host/helperProcess.ts).
 * It loads that entry and nothing of the app, and never needs Electron ready:
 * the entry answers its parent over Node's own channel, which it reads as
 * its parent as it would a utility process's port.
 *
 * Started any other way - by hand, with no channel, or for another entry -
 * it has no parent to answer, and ends with 1.
 */
export async function runWorkChild(words: readonly string[], mainDir: string): Promise<void> {
  const entry = workChildEntry(words[0]);
  if (!entry || !process.send) {
    process.exit(1);
    return;
  }
  // No Dock icon or menu bar, as the work mode it serves (./work.ts).
  if (hostPlatform() === "darwin") app.setActivationPolicy("prohibited");
  // Where Electron does become ready, it stays one process, as the work mode
  // does (./work.ts).
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("in-process-gpu");
  app.commandLine.appendSwitch("enable-features", "NetworkServiceInProcess2");
  // Electron's main process outlives its parent; a helper with no parent left ends.
  process.once("disconnect", () => app.exit(0));
  await import(pathToFileURL(join(mainDir, `${entry}.js`)).href);
}
