import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bundle, HOME_APP, stops, world } from "../../../tests/helpers/computerUpdateWorld";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { standInFirstmate } from "../../../tests/helpers/standInFirstmate";
import { readInstalled, writeInstalled } from "../helper/background";
import { keepApp } from "../helper/join";
import { sendCopy } from "./farBuilds";
import { MACOS } from "./farSystems";

/**
 * A home that runs from a folder with its version in the name sends its app
 * as `Infinitary.app` (docs/rebuild.md, "What the other Macs are sent").
 * Intent: FORK-2348, filed once five Macs refused every update a home sent
 * after its first switch by folder: "The home sent another app than the one
 * kept here, so nothing changed."
 */

// Real TLS on loopback, the Mac's own tar and ad hoc codesign.
vi.setConfig({ testTimeout: 20_000 });

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

/** The folder the switch keeps a build in (`scripts/app-switch.sh install`), as the home that failed ran from. */
const VERSIONED = "Infinitary-0.8.24+20270101.1032.app";

function inVersionedFolder(app: string): string {
  const moved = join(dirname(app), VERSIONED);
  renameSync(app, moved);
  return moved;
}

function plist(path: string, program: string, type: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<plist version="1.0"><dict>',
      `<key>CFBundleExecutable</key><string>${program}</string>`,
      `<key>CFBundleIdentifier</key><string>test.${program.replaceAll(" ", "-")}</string>`,
      `<key>CFBundlePackageType</key><string>${type}</string>`,
      "</dict></plist>",
      "",
    ].join("\n"),
  );
}

const FRAMEWORK = join("Contents", "Frameworks", "Electron Framework.framework");

/** A bundle with a framework laid out and linked as Electron's is, around a real program, signed with no identity. */
function signedBundle(marker: string): string {
  const app = bundle(marker, "Infinitary");
  copyFileSync("/usr/bin/true", join(app, "Contents", "MacOS", "Infinitary"));
  plist(join(app, "Contents", "Info.plist"), "Infinitary", "APPL");
  const framework = join(app, FRAMEWORK);
  plist(join(framework, "Versions", "A", "Resources", "Info.plist"), "Electron Framework", "FMWK");
  copyFileSync("/usr/bin/true", join(framework, "Versions", "A", "Electron Framework"));
  symlinkSync("A", join(framework, "Versions", "Current"));
  for (const name of ["Electron Framework", "Resources"])
    symlinkSync(`Versions/Current/${name}`, join(framework, name));
  for (const path of [framework, app])
    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", path], { stdio: "ignore" });
  return app;
}

describe.runIf(process.platform === "darwin")(
  "a home that runs from a folder with its version in the name",
  () => {
    it("updates a Mac over the connection, which keeps the copy in place of its own with its links and signature whole", async () => {
      const at = await world({ app: inVersionedFolder(signedBundle("the home's own copy")) });
      const kept = keepApp(bundle("the copy it kept", "Infinitary"), at.dataDir);
      writeInstalled(at.dataDir, { service: readInstalled(at.dataDir).service, app: kept });
      const before = at.start({ appVersion: "0.1.20" });
      await expect.poll(() => at.view()?.otherVersion?.updateBy).toBe("connection");

      const updating = at.computers.update(at.deviceId);
      expect(await Promise.race([before.ended, updating])).toBe("updated");
      at.start({ appVersion: HOME_APP });
      await updating;

      expect(readdirSync(join(at.dataDir, "app"))).toEqual(["Infinitary.app"]);
      expect(readFileSync(join(kept, "Contents", "Resources", "marker"), "utf8")).toBe(
        "the home's own copy\n",
      );
      const framework = join(kept, FRAMEWORK);
      expect({
        current: readlinkSync(join(framework, "Versions", "Current")),
        program: readlinkSync(join(framework, "Electron Framework")),
        resources: readlinkSync(join(framework, "Resources")),
      }).toEqual({
        current: "A",
        program: "Versions/Current/Electron Framework",
        resources: "Versions/Current/Resources",
      });
      const checked = spawnSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", kept], {
        encoding: "utf8",
      });
      expect(checked.status, checked.stderr).toBe(0);
    });

    it("updates a Mac over SSH, whose script starts the program the copy is named after", async () => {
      const record = join(scratchDir("infinitary-sent-name-"), "started");
      const app = inVersionedFolder(standInFirstmate(record, 502));
      const script = MACOS.update.bundle;
      if (!script) throw new Error("No update script.");
      // What sshd runs there, with the copy on its input.
      const there = spawn("/bin/sh", ["-c", script, "infinitary", "the-home", "this-mac", ""], {
        stdio: ["pipe", "ignore", "ignore"],
      });
      const ended = new Promise((resolve) => there.once("close", resolve));
      await sendCopy({ form: "bundle", path: app }, there.stdin);
      there.stdin.end();

      expect(await ended).toBe(0);
      expect(readFileSync(record, "utf8")).toMatch(
        /^started: work update --fetched \S+\/Infinitary\.app --from-home --home the-home --device this-mac\nthe home's own copy\n$/,
      );
    });
  },
);
