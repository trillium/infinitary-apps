import type { CardTerminal } from "@shared/fork_cardCommands";
import { getWorkDisplay } from "../helper/workDisplay";
import { personEnv } from "../hostEnv";
import { installedTerminals } from "./fork_cardTerminals";
import { onPath, openCommand, terminalEnv } from "./opener";

/** The terminals this computer has, as `inf:computer:terminals` answers and Settings lists them. */
export function localTerminals(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv = terminalEnv(personEnv(), getWorkDisplay()),
): CardTerminal[] {
  const found = onPath(env);
  return installedTerminals(
    platform,
    found,
    () => openCommand("", platform, env, found) !== undefined,
  );
}
