import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";
import { electronBinary } from "../../../tests/helpers/electronBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";

// The bundling `beforeAll` keeps the 60 s the other bundled helpers' files
// give theirs (docs/test-cohorts.md); each case keeps vitest's 5 s default.
const BUILD_MS = 60_000;
// A synchronous start holds the worker, so its own budget cannot end a stuck
// app: this ends it at that budget's wall cap, 20 times 5 s.
const WALL_CAP_MS = 100_000;

/**
 * A work run on a Mac where nobody is logged in at the screen never sees
 * Electron ready, and Electron starts no utility process before then. Asked
 * before Electron is ready - at the main module's top level, as Electron makes
 * every start wait for it - the work run's spawners start each helper as the
 * app's own program (./helperProcess.ts, ../workChild.ts): it answers as a
 * utility process would, and ends when its caller stops it.
 */

const root = resolve(__dirname, "../../..");
let appDir: string;

beforeAll(async () => {
  appDir = scratchDir("infinitary-helper-app-");
  const sqlite = pathToFileURL(
    createRequire(join(root, "package.json")).resolve("better-sqlite3"),
  ).href;
  await build({
    configFile: false,
    logLevel: "silent",
    root,
    resolve: {
      alias: { "@core": resolve(root, "src/core"), "@shared": resolve(root, "src/shared") },
    },
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: true,
      outDir: appDir,
      emptyOutDir: false,
      minify: false,
      target: "node24",
      rollupOptions: {
        input: {
          main: resolve(root, "tests/helpers/helperProcessApp.ts"),
          setAsideProcess: resolve(root, "src/core/files/setAsideProcess.ts"),
          axiProcess: resolve(root, "src/core/axi/axiProcess.ts"),
        },
        external: ["electron", "better-sqlite3"],
        output: {
          format: "es",
          entryFileNames: "[name].js",
          paths: { "better-sqlite3": sqlite },
        },
      },
    },
  });
  writeFileSync(
    join(appDir, "package.json"),
    JSON.stringify({ name: "helper-process-app", type: "module", main: "main.js" }),
  );
}, BUILD_MS);

/**
 * Linux runners have no display and no setuid sandbox: the switches an
 * AppImage and a display of the app's own give, which a helper carries.
 */
const SWITCHES = process.platform === "linux" ? ["--no-sandbox", "--ozone-platform=headless"] : [];

/** Starts the stand-in app with one ask, and reads the line it printed. */
function runApp(ask: object): Record<string, unknown> {
  const { ELECTRON_RUN_AS_NODE: _asNode, ...env } = process.env;
  const started = spawnSync(
    electronBinary(),
    [appDir, ...SWITCHES, `--user-data-dir=${scratchDir("infinitary-helper-app-data-")}`],
    {
      encoding: "utf8",
      env: { ...env, TEST_HELPER_ASK: JSON.stringify(ask) },
      timeout: WALL_CAP_MS,
    },
  );
  const line = started.stdout
    .split("\n")
    .filter((one) => one.startsWith("{"))
    .at(-1);
  expect(line, `${started.status} ${started.signal}\n${started.stderr}`).toBeDefined();
  return JSON.parse(line ?? "{}");
}

describe("a work run's helpers before Electron is ready", () => {
  it("sets files aside whole at once, each in the app's own program that ends when stopped, and a refusal arrives in its own words", () => {
    const home = scratchDir("infinitary-helper-app-home-");
    const shells = Buffer.from(
      "# List of acceptable shells for chpass(1).\n/bin/bash\n/bin/csh\n/bin/dash\n/bin/ksh\n/bin/sh\n/bin/tcsh\n/bin/zsh\n",
    );
    const hosts = Buffer.from(
      "##\n# Host Database\n##\n127.0.0.1\tlocalhost\n255.255.255.255\tbroadcasthost\n::1             localhost\n",
    );
    writeFileSync(join(home, "shells"), shells);
    writeFileSync(join(home, "hosts"), hosts);
    writeFileSync(join(home, "empty.txt"), "");
    const stagingDir = join(scratchDir("infinitary-helper-app-staging-"), "set-aside");
    const whole = (bytes: Buffer) => {
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      return { size: bytes.length, sha256, stagedSha256: sha256 };
    };

    const heard = runApp({
      kind: "copy",
      home,
      stagingDir,
      paths: ["~/shells", "~/hosts", "~/empty.txt"],
    });

    expect(heard).toEqual({
      readyWhenAsked: false,
      answers: [
        whole(shells),
        whole(hosts),
        { refused: "~/empty.txt is empty, so there is nothing to copy." },
      ],
      helpers: Array(3).fill({ otherProcess: true, endedOnKill: true }),
    });
    expect(readdirSync(stagingDir)).toEqual([]);
  });

  it("runs a task command in the app's own program, which answers it and ends when stopped", () => {
    const cwd = scratchDir("infinitary-helper-app-shell-");

    const heard = runApp({ kind: "command", tool: "infinitary-stops-axi", argv: ["--help"], cwd });

    expect(heard).toMatchObject({
      readyWhenAsked: false,
      exitCode: 0,
      helpers: [{ otherProcess: true, endedOnKill: true }],
    });
    expect(heard.stdout).toContain("infinitary-stops-axi add --label");
  });
});
