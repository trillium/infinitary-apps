import { execFile, spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { hostEnv } from "../hostEnv";
import type { BundleSigning } from "./homeCopyFollow";

/**
 * The Mac's own tools behind the home-copy route (`followHomeCopy`): reading
 * a bundle's signature and version, unpacking the home's archive, and the
 * swap that runs once this app has quit.
 */

function run(file: string, args: readonly string[]): Promise<{ code: number; text: string }> {
  return new Promise((resolve) => {
    execFile(file, [...args], { env: hostEnv(), maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
      const code = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
      resolve({ code, text: `${stdout}${stderr}` });
    });
  });
}

/**
 * The signing identity `codesign -d -r-` prints: the designated requirement,
 * which names the leaf certificate by its hash. Every Mac makes its own
 * self-signed certificate under one name (docs/local-code-signing.md), so only
 * the hash tells two Macs' certificates apart. A requirement that names a
 * single build (`cdhash`, an ad-hoc signature) is no identity.
 */
export function identityOf(report: string): string | null {
  const line = report
    .split("\n")
    .map((text) => text.trim())
    .find((text) => text.startsWith("designated => "));
  if (!line) return null;
  const requirement = line.slice("designated => ".length);
  return requirement.includes("cdhash") ? null : requirement;
}

export async function bundleSigning(bundle: string): Promise<BundleSigning> {
  const [verify, details] = await Promise.all([
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]),
    run("/usr/bin/codesign", ["-d", "-r-", bundle]),
  ]);
  return { whole: verify.code === 0, identity: identityOf(details.text) };
}

/**
 * The bundle's full version: a fork or release build's `self-map.json` names
 * it (`0.8.20+20261221.2350`), as `scripts/app-switch.sh` reads it, while its
 * Info.plist holds only the numeric core. A bundle with no self-map is read
 * from its Info.plist.
 */
// i18n-exempt: a path inside the bundle, never shown
const SELF_MAP = join("Resources", "self-map.json");

export async function bundleVersion(bundle: string): Promise<string> {
  try {
    const map = JSON.parse(
      await readFile(join(bundle, "Contents", SELF_MAP), "utf8"),
    ) as { version?: unknown };
    if (typeof map.version === "string" && map.version) return map.version;
  } catch {
    // No self-map: the Info.plist is what there is.
  }
  const { code, text } = await run("/usr/bin/plutil", [
    "-extract",
    "CFBundleShortVersionString",
    "raw",
    "-o",
    "-",
    join(bundle, "Contents", "Info.plist"),
  ]);
  if (code !== 0) throw new Error("The bundle names no version.");
  return text.trim();
}

/** Whether the bundle and the folder holding it can be renamed. */
export function folderLetsReplace(bundle: string): boolean {
  try {
    accessSync(dirname(bundle), constants.W_OK);
    accessSync(bundle, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** The tar that unpacks the home's archive into a folder; `done` settles with its exit. */
export function unpackInto(folder: string): {
  input: NodeJS.WritableStream;
  done: Promise<void>;
} {
  const tar = spawn("/usr/bin/tar", ["-xzf", "-", "-C", folder], {
    env: hostEnv(),
    stdio: ["pipe", "ignore", "ignore"],
  });
  const done = new Promise<void>((resolve, reject) => {
    tar.once("error", reject);
    tar.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`tar stopped with ${String(code)}`)),
    );
  });
  // Rejections are read by the caller through `done`.
  done.catch(() => {});
  return { input: tar.stdin, done };
}

/**
 * Waits for the app's process to end, then renames the running bundle to
 * `previous` and the staged one to its place, and opens it. Renaming moves
 * nothing under a running program, which is what a copy onto a live bundle
 * does wrong (docs/rebuild.md, "Switching between two builds"); a copy that
 * does not quit in a minute is left as it is (opened again, so a copy that
 * is gone is not left closed), and a rename that fails puts
 * the old one back and opens it. Nothing is deleted.
 */
// i18n-exempt: a shell script, never shown
const SWAP = `
pid="$1"; bundle="$2"; staged="$3"; previous="$4"; opener="$5"
waited=0
while kill -0 "$pid" 2>/dev/null; do
  waited=$((waited + 1))
  if [ "$waited" -gt 120 ]; then "$opener" "$bundle"; exit 3; fi
  sleep 0.5
done
if mkdir -p "$(dirname "$previous")" && mv "$bundle" "$previous"; then
  mv "$staged" "$bundle" || mv "$previous" "$bundle"
fi
"$opener" "$bundle"
`;

export function startSwap(
  swap: { bundle: string; staged: string; previous: string },
  pid: number = process.pid,
  opener = "/usr/bin/open",
): void {
  const child = spawn(
    "/bin/bash",
    ["-c", SWAP, "swap", String(pid), swap.bundle, swap.staged, swap.previous, opener],
    { detached: true, stdio: "ignore", env: hostEnv() },
  );
  child.unref();
}
