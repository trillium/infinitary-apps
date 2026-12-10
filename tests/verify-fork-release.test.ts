import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { forkArtifactProblems, forkVersionProblems } from "../scripts/verify-fork-release.mjs";
import { scratchDir } from "./helpers/scratchDirs.ts";

const SOURCE = "a".repeat(40);
const MAIN = "b".repeat(40);
const good = {
  version: "0.8.16-fork.2",
  source: SOURCE,
  main: MAIN,
  packaged: { version: "0.8.16-fork.2" },
  selfMap: { commit: SOURCE },
  contains: () => true,
};

describe("fork release gates", () => {
  it("accepts a fork stable and a fork alpha", () => {
    expect(forkVersionProblems("0.8.16-fork.2")).toEqual([]);
    expect(forkVersionProblems("0.8.16-alpha.113.fork.1")).toEqual([]);
  });

  it.each(["0.8.16", "0.8.16-alpha.113", "0.8.14-alpha.113-1", "0.8.16-fork", "0.8.16-fork.0"])(
    "refuses the upstream-looking version %s",
    (version) => {
      expect(forkVersionProblems(version)).toHaveLength(1);
    },
  );

  it("passes a fork's own build of its source", () => {
    expect(forkArtifactProblems(good)).toEqual([]);
  });

  it("refuses an upstream installer published under the fork's name", () => {
    const upstream = forkArtifactProblems({
      ...good,
      packaged: { version: "0.8.16" },
      selfMap: { commit: "c".repeat(40) },
    });
    expect(upstream.join("\n")).toMatch(/packaged app's version is 0\.8\.16/);
    expect(upstream.join("\n")).toMatch(/built from c+, not the release's source/);
  });

  it("refuses a build whose source lacks fork main's commit", () => {
    const problems = forkArtifactProblems({ ...good, contains: () => false });
    expect(problems.join("\n")).toMatch(/does not contain the fork's main commit/);
  });

  it("refuses an unreadable package", () => {
    expect(forkArtifactProblems({ ...good, packaged: null, selfMap: null })).toHaveLength(2);
  });
});

const GATE = fileURLToPath(new URL("../scripts/verify-fork-release.mjs", import.meta.url));

/** The library electron-builder packs app.asar with, installed only as its dependency. */
function asarLibrary(): { createPackage(src: string, dest: string): Promise<void> } {
  const fromBuilder = createRequire(createRequire(import.meta.url).resolve("electron-builder"));
  return createRequire(fromBuilder.resolve("app-builder-lib"))("@electron/asar");
}

/** A packaged app as electron-builder lays it out, with the project's own package.json at `version`. */
async function packedApp(version: string): Promise<{ app: string; resources: string }> {
  const app = join(scratchDir("fork-gate-app-"), "Infinitary.app");
  const resources = join(app, "Contents", "Resources");
  mkdirSync(resources, { recursive: true });
  const unpacked = scratchDir("fork-gate-unpacked-");
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  writeFileSync(join(unpacked, "package.json"), JSON.stringify({ ...manifest, version }));
  await asarLibrary().createPackage(unpacked, join(resources, "app.asar"));
  writeFileSync(join(resources, "self-map.json"), JSON.stringify({ version, commit: SOURCE }));
  return { app, resources };
}

function gate(app: string, version: string, cwd: string) {
  return spawnSync(process.execPath, [GATE, "artifact", app, "--version", version, "--source", SOURCE], {
    cwd,
    encoding: "utf8",
  });
}

// Guards the bug where the gate refused every real fork build as unreadable: it
// read app.asar through an asar command the project does not install, whose
// extract-file writes the member into the current folder instead of printing it.
describe("the fork gate's command line on a packed app", () => {
  it("reads the version from app.asar and writes nothing where it runs", async () => {
    const { app } = await packedApp("0.8.17-fork.1");
    const cwd = scratchDir("fork-gate-cwd-");

    const result = gate(app, "0.8.17-fork.1", cwd);

    expect(result.stderr).toBe("");
    expect(result.stdout).toBe("verify-fork-release: artifact passed\n");
    expect(result.status).toBe(0);
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("says why when app.asar cannot be read", async () => {
    const { app, resources } = await packedApp("0.8.17-fork.1");
    writeFileSync(join(resources, "app.asar"), "not an archive");

    const result = gate(app, "0.8.17-fork.1", scratchDir("fork-gate-cwd-"));

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/packaged app's version is unreadable/);
    expect(result.stderr).toMatch(/package\.json could not be read from app\.asar: \S/);
  });
});
