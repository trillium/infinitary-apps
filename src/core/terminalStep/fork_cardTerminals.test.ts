import { defaultTerminal } from "@shared/fork_cardCommands";
import { describe, expect, it } from "vitest";
import { installedTerminals, terminalOpenCommand, terminalToOpen } from "./fork_cardTerminals";

// Captain, by voice: steps that open terminal windows run in Herdr instead of
// the standard macOS Terminal; the fork's default terminal is Herdr where installed.

const FOUND = (name: string) => (name === "herdr" ? "/opt/homebrew/bin/herdr" : undefined);

describe("Herdr as a card command's terminal", () => {
  it("is the default where the computer has it, then WezTerm, then the system's own", () => {
    expect(defaultTerminal(["herdr", "wezterm", "system"])).toBe("herdr");
    expect(defaultTerminal(["wezterm", "system"])).toBe("wezterm");
    expect(defaultTerminal(["system"])).toBe("system");
  });

  it("is offered first on a Mac and on Linux when its program is found, and not on Windows", () => {
    expect(installedTerminals("darwin", FOUND, () => true, [], [])).toEqual(["herdr", "system"]);
    expect(installedTerminals("linux", FOUND, () => true, [], [])).toEqual(["herdr", "system"]);
    expect(installedTerminals("win32", FOUND, () => true, [], [])).toEqual(["system"]);
  });

  it("opens a tab in the running session whose pane runs the wrapper and leaves on exit 0", () => {
    const open = terminalOpenCommand(
      "herdr",
      "/tmp/infinitary-step-x/step.command",
      "darwin",
      false,
      FOUND,
    );
    expect(open?.program).toBe("/bin/sh");
    const script = open?.args[1] ?? "";
    expect(open?.args[0]).toBe("-c");
    expect(script).toContain("'/opt/homebrew/bin/herdr' tab create --no-focus");
    expect(script).toContain(
      `pane run "$pane" '/bin/sh '\\''/tmp/infinitary-step-x/step.command'\\'' && exit'`,
    );
  });

  it("comes to the front when the press was on that computer", () => {
    const open = terminalOpenCommand("herdr", "/tmp/f", "linux", true, FOUND);
    expect(open?.args[1]).toContain("tab create --focus");
  });

  it("cannot open where its program is missing", () => {
    expect(
      terminalOpenCommand("herdr", "/tmp/f", "linux", false, () => undefined, []),
    ).toBeUndefined();
  });
});

// FORK-1293's plan: the exact commands that open WezTerm and iTerm, and the system's own as the fallback.
describe("the commands that open each terminal", () => {
  const found = (name: string) => (name === "wezterm" ? "/usr/bin/wezterm" : undefined);

  it("opens WezTerm on a Mac in the background, and in front when pressed on that computer", () => {
    const away = terminalOpenCommand("wezterm", "/tmp/s.command", "darwin", false, found);
    expect(away).toEqual({
      program: "/usr/bin/open",
      args: ["-g", "-n", "-a", "WezTerm", "--args", "start", "--", "/bin/sh", "/tmp/s.command"],
    });
    const here = terminalOpenCommand("wezterm", "/tmp/s.command", "darwin", true, found);
    expect(here?.args).toEqual([
      "-n",
      "-a",
      "WezTerm",
      "--args",
      "start",
      "--",
      "/bin/sh",
      "/tmp/s.command",
    ]);
  });

  it("opens iTerm with open -a, and leaves the system's own to the caller's fallback", () => {
    expect(terminalOpenCommand("iterm", "/tmp/s.command", "darwin", false, found)).toEqual({
      program: "/usr/bin/open",
      args: ["-a", "iTerm", "/tmp/s.command"],
    });
    expect(terminalOpenCommand("system", "/tmp/s.command", "darwin", false, found)).toBeUndefined();
  });

  it("starts WezTerm on Linux with start -- /bin/sh", () => {
    expect(terminalOpenCommand("wezterm", "/tmp/s.sh", "linux", false, found)).toEqual({
      program: "/usr/bin/wezterm",
      args: ["start", "--", "/bin/sh", "/tmp/s.sh"],
    });
  });
});

// Captain, by voice: run in Herdr instead of the standard macOS Terminal. A computer without Herdr opens its own default, not the system's own.
describe("the terminal a press opens on a computer that lacks the pick", () => {
  it("opens WezTerm, not the system's own, on a Mac with WezTerm but no Herdr", () => {
    expect(terminalToOpen("herdr", ["wezterm", "iterm", "system"])).toBe("wezterm");
  });

  it("opens the system's own only when it has nothing else, and keeps a pick it has", () => {
    expect(terminalToOpen("herdr", ["system"])).toBe("system");
    expect(terminalToOpen("iterm", ["herdr", "iterm", "system"])).toBe("iterm");
  });
});
