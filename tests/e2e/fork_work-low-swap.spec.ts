import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import electronPath from "electron";
import type { AxiParentMessage } from "../../src/core/axi/protocol";
import { helperWords } from "../../src/core/helper/words";
import { pauseMark } from "../helpers/pauseMark";
import { scratchDir } from "../helpers/scratchDirs";
import { trackChildTree } from "../helpers/stopChildTree";
import { builtAppDir } from "./launch";
import {
  children,
  endRunWork,
  home,
  ME,
  RUN_START_TIMEOUT_MS,
  THIS_MAC,
  user,
  work,
} from "./runWork";
import { MAC_ONLY_TAG } from "./tags";

/**
 * macOS may pause none of the app's work processes when swap runs out
 * (SCR-2805: it suspended the work service, which stayed paused until someone
 * reopened the app). run-work.spec.ts holds a `work run` Electron is ready in;
 * these are the starts upstream's call at ready never reaches
 * (src/main/host/fork_lowSwapPause.ts). The mark is the kernel's own, read
 * from outside each process.
 */

test.afterEach(endRunWork);

/**
 * Denies the window server alone. Electron then never becomes ready while its
 * Node.js runs on, as on a Mac nobody is logged in to at the screen, which a
 * test cannot make of the Mac it runs on.
 */
const NO_WINDOW_SERVER =
  '(version 1)(allow default)(deny mach-lookup (global-name-regex #"^com\\.apple\\.windowserver"))';

test("on a Mac nobody is logged in to, macOS may not pause the app running work", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(process.platform !== "darwin", "only macOS pauses a program that allows it");
  const at = await home(ME.uid + 1);
  const me = user();
  expect(await work(["join", await at.link()], me.env, "yes\n").exited).toBe(0);
  const cwd = scratchDir("infinitary-low-swap-cwd-");
  const startedAt = Date.now();
  // sandbox-exec becomes the program it starts, so the child's pid is the run's own.
  const running = spawn(
    "/usr/bin/sandbox-exec",
    ["-p", NO_WINDOW_SERVER, electronPath as unknown as string, builtAppDir(), "work", "run"],
    { env: me.env, cwd, detached: true },
  );
  children.push(trackChildTree(running, cwd));
  let out = "";
  running.stdout.on("data", (chunk) => {
    out += String(chunk);
  });
  await expect
    .poll(() => out.split("\n"), { timeout: RUN_START_TIMEOUT_MS })
    .toContain(helperWords.inReach(THIS_MAC, "MacBook Pro")[0]);
  const log = () => readFileSync(join(me.dataDir, "work.log"), "utf8");
  await expect
    .poll(log, { timeout: 20_000 })
    .toContain(
      "[pause] macOS may not pause this server when memory runs out (mark 0x400 before, 0x0 after)",
    );
  expect(pauseMark(running.pid ?? 0)).toBe(0);
  // Upstream's call would have logged it within the first seconds, had Electron become ready.
  const said =
    log()
      .split("\n")
      .find((line) => line.includes("[pause]")) ?? "";
  expect(Date.parse(said.split(" ")[0] ?? "") - startedAt).toBeGreaterThanOrEqual(10_000);
});

test("on a Mac, macOS may not pause a helper a work run starts as the app's own program", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(process.platform !== "darwin", "only macOS pauses a program that allows it");
  const cwd = scratchDir("infinitary-low-swap-cwd-");
  const helper = spawn(
    electronPath as unknown as string,
    [
      builtAppDir(),
      `--user-data-dir=${scratchDir("infinitary-low-swap-data-")}`,
      "work",
      "child",
      "axiProcess",
    ],
    { env: user().env, cwd, detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] },
  );
  children.push(trackChildTree(helper, cwd));
  // Its answer shows its own code runs: a program just started carries no mark yet.
  const answered = new Promise<unknown>((resolve) => helper.once("message", resolve));
  helper.send({
    type: "run",
    run: 1,
    tool: "infinitary-stops-axi",
    argv: ["--help"],
    cwd,
    bin: "infinitary-stops-axi",
    version: "0.0.0",
  } satisfies AxiParentMessage);
  expect(await answered).toMatchObject({ type: "done", exitCode: 0 });
  expect(pauseMark(helper.pid ?? 0)).toBe(0);
});
