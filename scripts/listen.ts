#!/usr/bin/env node
/**
 * `pnpm listen`: builds Infinitary Listen from this copy and opens it
 * (docs/listen.md, "Running it"). `pnpm listen build` only builds it, as
 * its journey does before launching the built window.
 *
 * Listen takes this terminal's own environment, as `pnpm dev` does: a
 * person starts it from a shell, so there is no login environment to read
 * in its place.
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const built = spawnSync(
  process.execPath,
  [
    join(root, "node_modules/electron-vite/bin/electron-vite.js"),
    "build",
    "--config",
    "electron.vite.listen.config.ts",
  ],
  { cwd: root, stdio: "inherit" },
);
if (built.status !== 0) process.exit(built.status ?? 1);
if (process.argv[2] === "build") process.exit(0);

// The electron package's main export is the path of its own Electron.
const electron = createRequire(import.meta.url)("electron") as string;
const child = spawn(electron, [join(root, "out/listen/main/index.js")], {
  cwd: root,
  stdio: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
child.once("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
