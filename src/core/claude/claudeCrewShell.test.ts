import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withCrewShell } from "./claudeCrewShell";

// #363 (INF-10275): NixOS keeps bash in its system profile and on the
// person's search path, never in /bin, /usr/bin, /usr/local/bin or
// /opt/homebrew/bin, so a Claude crewmate with no SHELL got no crew shell.
const shell = { path: ["/app/axi-bin"] };
const prefix = "/app/axi-bin/infinitary-crew-shell";

describe("withCrewShell on a computer with no shell in the system's folders", () => {
  it("names NixOS's system-profile bash when SHELL is unset", () => {
    const present = new Set([prefix, "/run/current-system/sw/bin/bash"]);
    const env = withCrewShell({ PATH: "/usr/bin" }, shell, (path) => present.has(path));
    expect(env.CLAUDE_CODE_SHELL).toBe("/run/current-system/sw/bin/bash");
    expect(env.CLAUDE_CODE_SHELL_PREFIX).toBe(prefix);
  });

  it("names the bash on the search path when no folder it knows holds one", () => {
    const present = new Set([prefix, "/home/me/.nix-profile/bin/bash"]);
    const env = withCrewShell({ PATH: "relative/bin:/home/me/.nix-profile/bin" }, shell, (path) =>
      present.has(path),
    );
    expect(env.CLAUDE_CODE_SHELL).toBe("/home/me/.nix-profile/bin/bash");
  });

  it("keeps the system's own zsh or bash ahead of one on the search path", () => {
    const present = new Set([prefix, "/bin/bash", "/opt/tools/bin/zsh"]);
    const env = withCrewShell({ PATH: "/opt/tools/bin" }, shell, (path) => present.has(path));
    expect(env.CLAUDE_CODE_SHELL).toBe("/bin/bash");
  });
});

// SCR-2156: the client re-exports the setup token it read from descriptor 3
// into each shell it starts; the captain's words are that it never appears in
// a crew shell's environment.
describe("the crew shell prefix and the setup token", () => {
  it("runs a command with neither setup-token variable in its environment", () => {
    const script = join(process.cwd(), "resources/axi-bin/infinitary-crew-shell");
    const ran = spawnSync(script, ["env"], {
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin",
        CLAUDE_CODE_SHELL: "/bin/sh",
        CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-fixture-not-a-real-token",
        CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: "3",
        KEPT_VARIABLE: "kept",
      },
    });
    expect(ran.status).toBe(0);
    expect(ran.stdout).toContain("KEPT_VARIABLE=kept");
    expect(ran.stdout).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
  });
});
