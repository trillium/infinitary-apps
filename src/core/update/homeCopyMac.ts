import { execFile, spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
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
 * The signing identity `codesign -dvv` prints: its `Authority=` lines in
 * order, which name the certificate and the chain above it. An ad-hoc or
 * unsigned bundle has none. A team identifier, when there is one, rides
 * along, since two identities may share a name.
 */
export function identityOf(report: string): string | null {
  const lines = report.split("\n").map((line) => line.trim());
  const authorities = lines
    .filter((line) => line.startsWith("Authority="))
    .map((line) => line.slice("Authority=".length));
  if (authorities.length === 0) return null;
  const team = lines.find((line) => line.startsWith("TeamIdentifier="));
  // i18n-exempt: an identity compared as text, never shown
  const named = team && team !== "TeamIdentifier=not set" ? [`team ${team.slice(15)}`] : [];
  return [...authorities, ...named].join(" > ");
}

export async function bundleSigning(bundle: string): Promise<BundleSigning> {
  const [verify, details] = await Promise.all([
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]),
    run("/usr/bin/codesign", ["-dvv", bundle]),
  ]);
  return { whole: verify.code === 0, identity: identityOf(details.text) };
}

export async function bundleVersion(bundle: string): Promise<string> {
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

/** Whether the folder holding the bundle lets one in it be renamed. */
export function folderLetsReplace(bundle: string): boolean {
  try {
    accessSync(dirname(bundle), constants.W_OK);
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
 * does not quit in a minute is left as it is, and a rename that fails puts
 * the old one back and opens it. Nothing is deleted.
 */
// i18n-exempt: a shell script, never shown
const SWAP = `
pid="$1"; bundle="$2"; staged="$3"; previous="$4"; opener="$5"
waited=0
while kill -0 "$pid" 2>/dev/null; do
  waited=$((waited + 1))
  [ "$waited" -gt 120 ] && exit 3
  sleep 0.5
done
mkdir -p "$(dirname "$previous")" || exit 4
if mv "$bundle" "$previous"; then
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
