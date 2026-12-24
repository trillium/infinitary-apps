import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CardTerminal } from "@shared/cardCommands";
import type { OpenCommand } from "./opener";

/**
 * The terminals a computer can open a card's command in, and how each is
 * opened (docs/required-actions.md, "Run on a computer from any window").
 * WezTerm is started with `start -- /bin/sh <file>`: handing it the
 * `.command` file runs nothing while WezTerm is closed, and the program
 * path after `--` is what makes the window run it.
 */
const MAC_APPS: Record<Exclude<CardTerminal, "system">, string> = {
  wezterm: "WezTerm.app",
  iterm: "iTerm.app",
};

/** Which of WezTerm, iTerm and the system's own this computer has; `system` only where something opens one. */
export function installedTerminals(
  platform: NodeJS.Platform,
  found: (program: string) => string | undefined,
  systemOpens: () => boolean,
  // i18n-exempt: macOS folder names, never drawn for a person
  appFolders: readonly string[] = ["/Applications", join(homedir(), "Applications")],
): CardTerminal[] {
  const has = (app: string) => appFolders.some((folder) => existsSync(join(folder, app)));
  if (platform === "darwin")
    return [
      ...(has(MAC_APPS.wezterm) ? (["wezterm"] as const) : []),
      ...(has(MAC_APPS.iterm) ? (["iterm"] as const) : []),
      "system",
    ];
  if (platform === "win32") return ["system"];
  return [
    ...(found("wezterm") ? (["wezterm"] as const) : []),
    ...(systemOpens() ? (["system"] as const) : []),
  ];
}

/**
 * The command that opens `file` in `terminal`, or undefined when it cannot
 * here (the caller falls back to the system's own). `-g` keeps a Mac's
 * WezTerm behind the person's work when the press came from another window.
 */
export function terminalOpenCommand(
  terminal: CardTerminal,
  file: string,
  platform: NodeJS.Platform,
  forward: boolean,
  found: (program: string) => string | undefined,
): OpenCommand | undefined {
  if (platform === "darwin") {
    if (terminal === "wezterm")
      return {
        program: "/usr/bin/open",
        args: [
          ...(forward ? [] : ["-g"]),
          "-n",
          "-a",
          "WezTerm",
          "--args",
          "start",
          "--",
          "/bin/sh",
          file,
        ],
      };
    if (terminal === "iterm") return { program: "/usr/bin/open", args: ["-a", "iTerm", file] };
    return undefined;
  }
  if (platform === "linux" && terminal === "wezterm") {
    const program = found("wezterm");
    return program ? { program, args: ["start", "--", "/bin/sh", file] } : undefined;
  }
  return undefined;
}
