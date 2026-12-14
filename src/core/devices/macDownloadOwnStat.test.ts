import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bundle, HOME_APP, stops, world } from "../../../tests/helpers/computerUpdateWorld";
import { macRelease } from "../../../tests/helpers/macRelease";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { hostEnv } from "../hostEnv";

/**
 * A Mac a command added downloads this Mac's published version itself and counts it with
 * the Mac's own /usr/bin/stat (docs/devices.md, "Updating over the connection"), through
 * the same world as computerUpdate.test.ts's download cases. It sits apart from them
 * because they fill that file to the size warning line.
 */

// Integration budget (docs/test-cohorts.md): real TLS on loopback and a download from a
// local HTTPS release with curl, shasum, ditto and a stand-in codesign, the case 2.5 s at
// its fastest of three runs on an Apple silicon Mac.
vi.setConfig({ testTimeout: 15_000 });

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
  vi.unstubAllEnvs();
});

describe.runIf(process.platform === "darwin")("a Mac a command added", () => {
  // On a Mac whose own stat comes first, as a CI Mac's does, every other download case
  // runs with /usr/bin/stat, so only this case catches a bare stat in the instructions.
  it("downloads and counts its version itself when its search path finds GNU coreutils' stat first", async () => {
    const release = await macRelease(bundle("the published copy"));
    stops.push(() => release.stop());
    vi.stubEnv("CURL_CA_BUNDLE", release.cert);
    const download = { url: release.downloads[release.publicUrl] ?? "", sha256: release.sha256 };
    const gnu = scratchDir("infinitary-gnu-stat-");
    // As GNU coreutils' stat answers `stat -f %z FILE`: -f asks for the file system's
    // status, and %z is read as a second file.
    writeFileSync(
      join(gnu, "stat"),
      [
        "#!/bin/sh",
        `echo "stat: cannot read file system information for '%z': No such file or directory" >&2`,
        `printf '  File: "%s"\\n    ID: 100000f0000001a Namelen: ?       Type: apfs\\n' "$3"`,
        "exit 1",
      ].join("\n"),
      { mode: 0o755 },
    );
    vi.stubEnv("PATH", `${gnu}:${process.env.PATH ?? ""}`);
    // The download's own environment finds it first; the Mac's stat answers 0.
    expect(spawnSync("stat", ["-f", "%z", gnu], { env: hostEnv() }).status).toBe(1);
    const at = await world({ kept: true, fromAnotherMac: true, download });
    const before = at.start({
      appVersion: "0.1.20",
      verifier: release.programs["/usr/bin/codesign"],
    });
    await expect.poll(() => at.view()?.otherVersion?.downloads).toBe(true);
    const updating = at.computers.update(at.deviceId);
    expect(await before.ended).toBe("updated");
    at.start({ appVersion: HOME_APP });
    await updating;
    expect(at.kept()).toBe("the published copy");
    expect(at.said.filter((event) => event.copy?.download).at(-1)?.copy?.download).toEqual({
      received: release.size,
      total: release.size,
    });
    expect(at.said.some((event) => event.copy?.state === "sending")).toBe(false);
  });
});
