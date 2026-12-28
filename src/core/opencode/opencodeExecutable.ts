import { accessSync, constants, statSync } from "node:fs";
import { posix, win32 } from "node:path";
import { settingFrom } from "@shared/envSettings";
import { hostPlatform } from "../platform";

/**
 * The OpenCode program the person installed (`opencode`), found the way the
 * Antigravity program is found: known install folders, then the search path.
 * The app ships and downloads none, and never runs a path inside its own
 * archive.
 */

export type OpenCodeExecutableOptions = {
  readonly platform?: NodeJS.Platform;
  readonly isExecutable?: (path: string) => boolean;
};

function knownHomes(env: NodeJS.ProcessEnv, isWindows: boolean): string[] {
  if (isWindows) {
    return env.USERPROFILE ? [win32.join(env.USERPROFILE, ".opencode", "bin")] : [];
  }
  const home = env.HOME;
  return [
    ...(home ? [posix.join(home, ".opencode", "bin")] : []),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...(home ? [posix.join(home, ".local", "bin")] : []),
  ];
}

export function resolveOpencodeExecutable(
  env: NodeJS.ProcessEnv,
  options: OpenCodeExecutableOptions = {},
): string | undefined {
  const isWindows = (options.platform ?? hostPlatform()) === "win32";
  const pathMod = isWindows ? win32 : posix;
  const program = isWindows ? "opencode.exe" : "opencode";
  const check = options.isExecutable ?? isExecutable;
  // `INFINITARY_OPENCODE_LOOKUP=home` searches the home's folders alone, so a
  // journey never finds the program installed on the computer it runs on.
  const homeOnly = settingFrom(env, "OPENCODE_LOOKUP") === "home";
  const home = isWindows ? env.USERPROFILE : env.HOME;
  const known = knownHomes(env, isWindows).filter(
    (dir) => !homeOnly || (home !== undefined && dir.startsWith(home)),
  );
  for (const dir of known) {
    const candidate = pathMod.join(dir, program);
    if (check(candidate) && !candidate.includes(".asar")) return candidate;
  }
  for (const dir of homeOnly ? [] : (env.PATH ?? "").split(pathMod.delimiter)) {
    if (!dir) continue;
    const candidate = pathMod.join(dir, program);
    if (check(candidate) && !candidate.includes(".asar")) return candidate;
  }
  return undefined;
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
