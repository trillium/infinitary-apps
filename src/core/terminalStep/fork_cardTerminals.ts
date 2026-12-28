import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type CardTerminal, defaultTerminal } from "@shared/fork_cardCommands";
import type { OpenCommand } from "./opener";
import { shellQuote } from "./wrapper";

/**
 * The terminals a computer can open a card's command in, and how each is
 * opened (docs/required-actions.md, "Run on a computer from any window").
 * Herdr, the default where installed, gets a new tab in its running session.
 * WezTerm is started with `start -- /bin/sh <file>`: handing it the
 * `.command` file runs nothing while WezTerm is closed, and the program
 * path after `--` is what makes the window run it.
 */
const MAC_APPS: Record<"wezterm" | "iterm", string> = {
  wezterm: "WezTerm.app",
  iterm: "iTerm.app",
};

/**
 * Herdr is a terminal workspace manager with no app bundle: it is installed
 * where its program is. A Mac app launched from the Dock has no Homebrew
 * folder on its PATH, so the usual install folders are read too.
 */
export function herdrProgram(
  found: (program: string) => string | undefined,
  // i18n-exempt: install folders, never drawn for a person
  places: readonly string[] = [
    "/opt/homebrew/bin/herdr",
    "/usr/local/bin/herdr",
    join(homedir(), ".local", "bin", "herdr"),
  ],
): string | undefined {
  return found("herdr") ?? places.find((path) => existsSync(path));
}

/** Which of Herdr, WezTerm, iTerm and the system's own this computer has; `system` only where something opens one. */
export function installedTerminals(
  platform: NodeJS.Platform,
  found: (program: string) => string | undefined,
  systemOpens: () => boolean,
  // i18n-exempt: macOS folder names, never drawn for a person
  appFolders: readonly string[] = ["/Applications", join(homedir(), "Applications")],
  herdrPlaces?: readonly string[],
): CardTerminal[] {
  const has = (app: string) => appFolders.some((folder) => existsSync(join(folder, app)));
  const herdr =
    platform !== "win32" && herdrProgram(found, herdrPlaces) ? (["herdr"] as const) : [];
  if (platform === "darwin")
    return [
      ...herdr,
      ...(has(MAC_APPS.wezterm) ? (["wezterm"] as const) : []),
      ...(has(MAC_APPS.iterm) ? (["iterm"] as const) : []),
      "system",
    ];
  if (platform === "win32") return ["system"];
  return [
    ...herdr,
    ...(found("wezterm") ? (["wezterm"] as const) : []),
    ...(systemOpens() ? (["system"] as const) : []),
  ];
}

/** The terminal a press opens: the pick when this computer has it, else this computer's own default, so a Mac without Herdr opens WezTerm and never the system's own by rote. */
export function terminalToOpen(pick: CardTerminal, have: readonly CardTerminal[]): CardTerminal {
  return have.includes(pick) ? pick : defaultTerminal(have);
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
  herdrPlaces?: readonly string[],
): OpenCommand | undefined {
  // A new tab in Herdr's running session, whose pane runs the wrapper and
  // leaves with it on exit 0; `herdr` fails when no session answers, so the
  // press says no terminal opened instead of waiting on nothing.
  if (terminal === "herdr" && platform !== "win32") {
    const program = herdrProgram(found, herdrPlaces);
    if (!program) return undefined;
    // i18n-exempt: the tab's name in Herdr, a shell argument
    const script = [
      `pane=$(${shellQuote(program)} tab create ${forward ? "--focus" : "--no-focus"} --label 'Infinitary step' | sed -n 's/.*"root_pane":{[^}]*"pane_id":"\\([^"]*\\)".*/\\1/p')`,
      `[ -n "$pane" ] && ${shellQuote(program)} pane run "$pane" ${shellQuote(`/bin/sh ${shellQuote(file)} && exit`)}`,
    ].join("; ");
    return { program: "/bin/sh", args: ["-c", script] };
  }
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
