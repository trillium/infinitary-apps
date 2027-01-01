import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";

/** Every running process's command line, or none where the list cannot be read. */
async function commandLines(): Promise<string[]> {
  if (hostPlatform() === "win32") return [];
  try {
    const { stdout } = await promisify(execFile)("ps", ["-axo", "command="], {
      encoding: "utf8",
      env: hostEnv({ LC_ALL: "C" }),
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout.split("\n");
  } catch {
    return [];
  }
}

/**
 * Answers whether a process still runs from a folder, reading the process
 * list once, at the first ask: the fork switches builds by folder and never
 * by rename (docs/rebuild.md, "Switching between two builds"), so a build
 * that was left can still have a load run or a connected program's bridge
 * going in its folder, and a clean-up leaves that folder alone until they
 * end.
 *
 * A process counts when its command line names a path inside the folder,
 * wherever in the line: a script started as `/bin/sh <folder>/...` runs from
 * it as much as a program whose own path begins there. A process that only
 * names such a path as an argument keeps the folder too, which errs toward
 * keeping it.
 */
export function folderRuns(
  commands: () => Promise<string[]> = commandLines,
): (folder: string) => Promise<boolean> {
  let lines: Promise<string[]> | undefined;
  return async (folder) => {
    lines ??= commands();
    const inside = `${folder}/`;
    return (await lines).some((line) => line.includes(inside));
  };
}
