import { execFileSync } from "node:child_process";

/**
 * The commit the renderer bundle is built from, stamped into it so a window
 * or page still running code it loaded before an update says which build it
 * holds (`screen-state.md`). A build with no git copy, such as one from an
 * archive, stamps nothing, and the page reports none.
 */
export function rendererCommit(cwd: string): string {
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /^[a-f0-9]{40,64}$/.test(commit) ? commit : "";
  } catch {
    return "";
  }
}
