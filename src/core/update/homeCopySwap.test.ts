import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { startSwap } from "./homeCopyMac";

// FORK-159's part view-follows-home: the app is replaced only once it has quit, by renaming,
// never by copying onto a running bundle (docs/rebuild.md, "Switching between two builds").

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

async function waitFor(path: string): Promise<string> {
  for (let tries = 0; tries < 100; tries++) {
    if (existsSync(path)) return readFileSync(path, "utf8");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("The swap never opened the app.");
}

describe("the swap that replaces this app", () => {
  it("waits for the app to quit, keeps the replaced bundle and opens the new one in its place", async () => {
    const f = folder();
    // A process standing for the app, which the swap must wait for.
    const app = execFileSync("/bin/sh", ["-c", "sleep 1 & echo $!"], { encoding: "utf8" }).trim();
    startSwap({ bundle: f.bundle, staged: f.staged, previous: f.previous }, Number(app), f.opener);
    // Still running: nothing moved.
    expect(readFileSync(join(f.bundle, "version"), "utf8")).toBe("old");
    expect(await waitFor(f.opened)).toBe("new");
    expect(readFileSync(join(f.bundle, "version"), "utf8")).toBe("new");
    expect(readFileSync(join(f.previous, "version"), "utf8")).toBe("old");
    expect(existsSync(f.staged)).toBe(false);
  });

  it("puts the old bundle back and opens it when the new one cannot take its place", async () => {
    const f = folder();
    // A staged bundle that is gone, as a copy the person removed would be.
    execFileSync("/bin/rm", ["-rf", f.staged]);
    startSwap({ bundle: f.bundle, staged: f.staged, previous: f.previous }, 2 ** 22, f.opener);
    expect(await waitFor(f.opened)).toBe("old");
    expect(readFileSync(join(f.bundle, "version"), "utf8")).toBe("old");
  });
});
