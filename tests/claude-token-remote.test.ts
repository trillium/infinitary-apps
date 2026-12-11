import { execFile, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main } from "../scripts/claude-token.ts";
import { addToken, type RunSsh, remoteWriter, sendToken } from "../scripts/setup-token-folder.ts";
import { tokenDigest } from "../scripts/setup-token-mint.ts";

// Made-up token with the shape the client prints; it is no one's.
const TOKEN = "sk-ant-oat01-FAKE0123456789abcdefghijklmnopqrstuvwxyzABCDEFG_-xyz";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "claude-token-remote-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the program a computer runs for a token sent over ssh", () => {
  /** Runs the remote program on this computer in a scratch home, as ssh would on another: the token only on stdin. */
  function localSsh(home: string, seen: string[][] = []): RunSsh {
    return async (args, stdin) => {
      seen.push([...args]);
      const command = args[args.length - 1] as string;
      return await new Promise((resolve) => {
        const child = execFile(
          "/bin/sh",
          ["-c", command],
          { env: { ...process.env, HOME: home, PATH: process.env.PATH } },
          (error, stdout, stderr) =>
            resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
        );
        child.stdin?.end(stdin);
      });
    };
  }

  it("writes the file there at mode 600 with the token only on standard input", async () => {
    const home = join(root, "remote-home");
    await mkdir(home);
    const seen: string[][] = [];
    const result = await sendToken("mini", "work", TOKEN, { run: localSsh(home, seen) });
    expect(result.ok).toBe(true);
    const file = join(home, ".config", "claude-tokens", "work.token");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(home, ".config", "claude-tokens"))).mode & 0o777).toBe(0o700);
    expect(await readFile(file, "utf8")).toBe(`${TOKEN}\n`);
    expect(result.lines.join("\n")).toContain(tokenDigest(TOKEN));
    expect(result.lines.join("\n")).not.toContain(TOKEN);
    expect(seen.flat().join(" ")).not.toContain(TOKEN);
    expect(seen.flat().join(" ")).not.toContain("work");
    const again = await sendToken("mini", "work", TOKEN, { run: localSsh(home) });
    expect(again.lines.join("\n")).toContain("unchanged");
  });

  it("refuses on the far side what it refuses here, writing nothing", async () => {
    const home = join(root, "remote-home");
    await mkdir(home);
    const bad = await new Promise<string>((resolve) => {
      const child = execFile(
        "/bin/sh",
        ["-c", remoteWriter(undefined)],
        { env: { ...process.env, HOME: home } },
        (_e, out) => resolve(out),
      );
      child.stdin?.end("../evil\nnot a token\n");
    });
    expect(bad).toContain("FAIL");
    expect(bad).not.toContain("WROTE");
    await expect(
      stat(join(home, ".config", "claude-tokens", "..", "evil.token")),
    ).rejects.toThrow();
    await expect(stat(join(home, ".config", "claude-tokens", "work.token"))).rejects.toThrow();
  });

  it("writes to a folder named on the far side, quoted", async () => {
    const home = join(root, "remote-home");
    const dir = join(root, "odd folder's name");
    await mkdir(home);
    const result = await sendToken("mini", "work", TOKEN, {
      run: localSsh(home),
      remoteFolder: dir,
    });
    expect(result.ok).toBe(true);
    expect((await stat(join(dir, "work.token"))).mode & 0o777).toBe(0o600);
  });

  it("reports a far side whose run settings name a pool as not yet used", async () => {
    const home = join(root, "remote-home");
    await mkdir(join(home, ".infinitary-setup"), { recursive: true });
    await writeFile(
      join(home, ".infinitary-setup", "run-settings.json"),
      '{"claudeTokenPool":{"tokens":[]}}',
    );
    const result = await sendToken("mini", "work", TOKEN, { run: localSsh(home) });
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain("claudeTokenPool");
  });
});

// Intent (FORK-355): a --ssh-option ConnectTimeout replaces the send's own 15 seconds, while
// BatchMode=no leaves BatchMode on, as FORK-335 made setup-remote.sh do. ssh keeps the first
// value it gets for each option, so the order of the arguments decides both.
describe("--ssh-option values for options the send sets itself", () => {
  it("let a ConnectTimeout replace its own and leave BatchMode on", async () => {
    const folder = join(root, "tokens");
    await addToken(folder, "work", TOKEN);
    const calls: string[][] = [];
    const ssh: RunSsh = async (args) => {
      calls.push([...args]);
      return { code: 0, stdout: "WROTE\nMODE 600\nFOLDER /x\nSTOPPED\n", stderr: "" };
    };
    const passed = ["ConnectTimeout=30", "BatchMode=no"].flatMap((option) => [
      "--ssh-option",
      option,
    ]);

    const code = await main(["send", "work", "--to", "mini", "--folder", folder, ...passed], {
      stdin: async () => "",
      stdinIsTerminal: () => false,
      out: () => {},
      err: () => {},
      ssh,
    });

    expect(code).toBe(0);
    expect(calls).toHaveLength(1);
    // ssh's own reading of the call's arguments, with no ssh settings file (-F /dev/null).
    const read = spawnSync("ssh", ["-G", "-F", "/dev/null", ...(calls[0] as string[])], {
      encoding: "utf8",
    });
    expect(read.status).toBe(0);
    expect(read.stdout).toMatch(/^hostname mini$/m);
    expect(read.stdout).toMatch(/^connecttimeout 30$/m);
    expect(read.stdout).toMatch(/^batchmode yes$/m);
  });
});
