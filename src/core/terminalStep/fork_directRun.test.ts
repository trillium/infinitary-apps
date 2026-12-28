import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { removeLater } from "../../../tests/helpers/scratchDirs";
import { directWatch, keepRun, keptRun, wantsHiddenLine } from "./fork_directRun";

// FORK-1293's plan, item 7: the card comes back at a password prompt (stty
// shows icanon with -echo) and after 2 minutes still running with the output
// so far; FORK-1305's review: a kept run's folder, which holds the command's
// output, goes when the computer's own wait ends.

// Two real `stty -a` flag lines of a macOS terminal.
const AT_A_SHELL = "lflags: icanon isig iexten echo echoe echok echoke -echonl echoctl";
const AT_A_PASSWORD = "lflags: icanon isig iexten -echo echoe echok echoke -echonl echoctl";

describe("a password prompt as the terminal's settings show it", () => {
  it("reads icanon with -echo as waiting for a hidden line", () => {
    expect(wantsHiddenLine(AT_A_PASSWORD)).toBe(true);
  });

  it("reads a shell's settings, and a raw mode with no icanon, as no prompt", () => {
    expect(wantsHiddenLine(AT_A_SHELL)).toBe(false);
    expect(wantsHiddenLine("lflags: -icanon -echo")).toBe(false);
  });
});

describe("a direct run's folder", () => {
  afterEach(() => vi.useRealTimers());

  it("answers long, with the output so far, once the wait has passed", async () => {
    const dir = removeLater(await mkdtemp(join(tmpdir(), "direct-watch-")));
    await writeFile(join(dir, "output"), "building\n");
    const watch = directWatch({ platform: "darwin", directWaitMs: 0 });
    expect(await watch(dir)).toEqual({ status: "waiting", why: "long", output: "building" });
  });

  it("keeps no answer while the command runs inside its wait", async () => {
    const dir = removeLater(await mkdtemp(join(tmpdir(), "direct-watch-")));
    expect(await directWatch({ platform: "darwin", directWaitMs: 60_000 })(dir)).toBeUndefined();
  });

  it("is removed when the computer's own wait ends with no end order", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kept-run-"));
    vi.useFakeTimers();
    keepRun("run-lost", dir, 1_000);
    expect(keptRun("run-lost")).toBe(dir);
    await vi.advanceTimersByTimeAsync(1_001);
    vi.useRealTimers();
    expect(keptRun("run-lost")).toBeUndefined();
    await vi.waitFor(() => expect(existsSync(dir)).toBe(false));
  });
});
