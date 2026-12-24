import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";
import { electronBinary } from "../../../tests/helpers/electronBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";

const BUILD_MS = 60_000;
/** The kernel flag that marks a process for the low-swap pause. */
const LOW_SWAP_MARK = 0x400;

const root = resolve(__dirname, "../../..");
let appDir: string;

beforeAll(async () => {
  appDir = scratchDir("infinitary-low-swap-app-");
  const koffi = pathToFileURL(createRequire(join(root, "package.json")).resolve("koffi")).href;
  await build({
    configFile: false,
    logLevel: "silent",
    root,
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: true,
      outDir: appDir,
      emptyOutDir: false,
      minify: false,
      target: "node24",
      rollupOptions: {
        input: { main: resolve(root, "tests/helpers/lowSwapPauseApp.ts") },
        external: ["electron", "koffi"],
        output: { format: "es", entryFileNames: "[name].js", paths: { koffi } },
      },
    },
  });
  writeFileSync(
    join(appDir, "package.json"),
    JSON.stringify({ name: "low-swap-app", type: "module", main: "main.js" }),
  );
}, BUILD_MS);

function flagsOfAnElectronMain(optOut: boolean): number {
  const { ELECTRON_RUN_AS_NODE: _asNode, ...env } = process.env;
  const started = spawnSync(
    electronBinary(),
    [appDir, `--user-data-dir=${scratchDir("infinitary-low-swap-data-")}`],
    { encoding: "utf8", env: { ...env, TEST_OPT_OUT: optOut ? "1" : "0" }, timeout: 60_000 },
  );
  const line = started.stdout.split("\n").find((one) => one.startsWith("{"));
  expect(line, `${started.status} ${started.signal}\n${started.stderr}`).toBeDefined();
  return (JSON.parse(line ?? "{}") as { flags: number }).flags;
}

// SCR-2805: macOS suspended the work service, then the window, when swap ran out.
describe.skipIf(process.platform !== "darwin")("the low-swap pause mark", () => {
  it("is set on an Electron main process and cleared by the opt-out", () => {
    expect(flagsOfAnElectronMain(false) & LOW_SWAP_MARK).toBe(LOW_SWAP_MARK);
    expect(flagsOfAnElectronMain(true) & LOW_SWAP_MARK).toBe(0);
  }, 120_000);
});
