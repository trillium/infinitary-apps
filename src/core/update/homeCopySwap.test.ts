import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { startSwap } from "./homeCopyMac";

// FORK-159's part view-follows-home: the app is replaced only once it has quit, by renaming,
// never by copying onto a running bundle (docs/rebuild.md, "Switching between two builds").

// Integration budget (docs/test-cohorts.md): each test starts a shell and a process and waits 1.5 s.
vi.setConfig({ testTimeout: 15_000 });

/** A folder holding the running bundle, the staged one and a stand-in `open` that records what it opened. */
function folder() {
  const dir = scratchDir("home-copy-swap-");
  const bundle = join(dir, "Applications", "Infinitary.app");
  const staged = join(dir, "data", "staged", "Infinitary.app");
  const previous = join(dir, "data", "previous", "Infinitary-old.app");
  for (const [path, version] of [
    [bundle, "old"],
    [staged, "new"],
  ] as const) {
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "version"), version);
  }
  const opened = join(dir, "opened");
  const opener = join(dir, "open");
  writeFileSync(opener, `#!/bin/sh\ncat "$1/version" >> "${opened}"\n`, { mode: 0o755 });
  return { dir, bundle, staged, previous, opened, opener };
}

const read = (path: string) => readFileSync(path, "utf8");

describe("the swap that replaces this app", () => {
  it("waits for the app to quit, keeps the replaced bundle and opens the new one in its place", async () => {
    const f = folder();
    // A process standing for the app, which the swap must wait for. Its output goes nowhere,
    // so nothing here waits on it.
    const app = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
    try {
      startSwap(
        { bundle: f.bundle, staged: f.staged, previous: f.previous },
        app.pid as number,
        f.opener,
      );
      // The swap has had time to run its first check, and the app is still running: nothing moved.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(read(join(f.bundle, "version"))).toBe("old");
      expect(existsSync(f.opened)).toBe(false);
    } finally {
      app.kill();
    }
    await vi.waitFor(() => expect(existsSync(f.opened)).toBe(true), { timeout: 10_000 });
    expect(read(f.opened)).toBe("new");
    expect(read(join(f.bundle, "version"))).toBe("new");
    expect(read(join(f.previous, "version"))).toBe("old");
    expect(existsSync(f.staged)).toBe(false);
  });

  it("puts the old bundle back and opens it when the new one cannot take its place", async () => {
    const f = folder();
    // A staged bundle that is gone, as a copy the person removed would be.
    execFileSync("/bin/rm", ["-rf", f.staged]);
    startSwap({ bundle: f.bundle, staged: f.staged, previous: f.previous }, 2 ** 22, f.opener);
    await vi.waitFor(() => expect(existsSync(f.opened)).toBe(true), { timeout: 10_000 });
    expect(read(f.opened)).toBe("old");
    expect(read(join(f.bundle, "version"))).toBe("old");
  });
});
