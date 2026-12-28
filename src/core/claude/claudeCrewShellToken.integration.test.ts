import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The client re-exports the setup token it read from descriptor 3 into each
// shell it starts, so the prefix strips it.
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

  // A build tool such as xcodebuild saves the environment it was started with
  // into its build data, so a program the command starts must not hold it either.
  it("keeps both variables, and the token's value, out of a program the command starts", () => {
    const script = join(process.cwd(), "resources/axi-bin/infinitary-crew-shell");
    const token = "sk-ant-oat01-fixture-not-a-real-token";
    const ran = spawnSync(script, ["sh -c 'env; sh -c env'"], {
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin",
        CLAUDE_CODE_SHELL: "/bin/sh",
        CLAUDE_CODE_OAUTH_TOKEN: token,
        CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: "3",
        KEPT_VARIABLE: "kept",
      },
    });
    expect(ran.status).toBe(0);
    expect(ran.stdout).toContain("KEPT_VARIABLE=kept");
    expect(ran.stdout).not.toContain(token);
    expect(ran.stdout).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
  });
});
