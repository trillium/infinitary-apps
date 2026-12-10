import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers/scratchDirs.ts";

const GATE = fileURLToPath(new URL("../scripts/verify-fork-release.mjs", import.meta.url));
const SOURCE = "a".repeat(40);

/** The library electron-builder packs app.asar with, installed only as its dependency. */
function asarLibrary(): { createPackage(src: string, dest: string): Promise<void> } {
  const fromBuilder = createRequire(createRequire(import.meta.url).resolve("electron-builder"));
  return createRequire(fromBuilder.resolve("app-builder-lib"))("@electron/asar");
}

/** A packaged app as electron-builder lays it out, with the project's own package.json at `version`. */
async function packedApp(version: string): Promise<string> {
  const app = join(scratchDir("fork-gate-app-"), "Infinitary.app");
  const resources = join(app, "Contents", "Resources");
  mkdirSync(resources, { recursive: true });
  const unpacked = scratchDir("fork-gate-unpacked-");
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  writeFileSync(join(unpacked, "package.json"), JSON.stringify({ ...manifest, version }));
  await asarLibrary().createPackage(unpacked, join(resources, "app.asar"));
  writeFileSync(join(resources, "self-map.json"), JSON.stringify({ version, commit: SOURCE }));
  return app;
}

// Guards the bug where the gate refused every real fork build as unreadable: it
// read app.asar through an asar command the project does not install, whose
// extract-file writes the member into the current folder instead of printing it.
describe("the fork gate's command line on a packed app", () => {
  it("reads the version from app.asar and writes nothing where it runs", async () => {
    const app = await packedApp("0.8.17-fork.1");
    const cwd = scratchDir("fork-gate-cwd-");

    const result = spawnSync(
      process.execPath,
      [GATE, "artifact", app, "--version", "0.8.17-fork.1", "--source", SOURCE],
      { cwd, encoding: "utf8" },
    );

    expect(result.stderr).toBe("");
    expect(result.stdout).toBe("verify-fork-release: artifact passed\n");
    expect(result.status).toBe(0);
    expect(readdirSync(cwd)).toEqual([]);
  });
});
