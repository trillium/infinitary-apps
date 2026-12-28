import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { bundleVersion, identityOf } from "./homeCopyMac";

// FORK-159's part view-follows-home: "check that its code signature names the same signing
// identity as the running copy", and the home's full version, which a fork build's Info.plist
// does not hold. The review of that part found that every Mac's self-signed certificate has the
// same name, so only the leaf certificate's hash tells two Macs apart.

// What `codesign -d -r-` prints for the fork's own builds on two Macs (docs/local-code-signing.md),
// for a Developer ID build and for an ad-hoc one.
const MAC_A = `Executable=/Applications/Infinitary.app/Contents/MacOS/Infinitary
designated => identifier "com.getinfinitary.infinitary.dev" and certificate leaf = H"fcc600c2b387a6bef455687b68d4c39dc3a9143c"`;
const MAC_B = `Executable=/Applications/Infinitary.app/Contents/MacOS/Infinitary
designated => identifier "com.getinfinitary.infinitary.dev" and certificate leaf = H"0123456789abcdef0123456789abcdef01234567"`;
const ADHOC = `Executable=/Applications/Infinitary.app/Contents/MacOS/Infinitary
designated => cdhash H"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b"`;

describe("the signing identity of a bundle", () => {
  it("is the designated requirement, which names the leaf certificate", () => {
    expect(identityOf(MAC_A)).toBe(
      'identifier "com.getinfinitary.infinitary.dev" and certificate leaf = H"fcc600c2b387a6bef455687b68d4c39dc3a9143c"',
    );
  });

  it("differs between two Macs' certificates that share a name", () => {
    expect(identityOf(MAC_A)).not.toBe(identityOf(MAC_B));
  });

  it("is none for an ad-hoc or unsigned bundle", () => {
    expect(identityOf(ADHOC)).toBeNull();
    expect(identityOf("")).toBeNull();
  });
});

describe("the version of a bundle", () => {
  it("is the full version its self-map names, not the numeric core its Info.plist holds", async () => {
    const bundle = join(scratchDir("home-copy-version-"), "Infinitary.app");
    mkdirSync(join(bundle, "Contents", "Resources"), { recursive: true });
    writeFileSync(
      join(bundle, "Contents", "Resources", "self-map.json"),
      JSON.stringify({ version: "0.8.20+20261221.2350", commit: "43febfb51d" }),
    );
    writeFileSync(
      join(bundle, "Contents", "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>0.8.20</string></dict></plist>`,
    );
    expect(await bundleVersion(bundle)).toBe("0.8.20+20261221.2350");
  });
});
