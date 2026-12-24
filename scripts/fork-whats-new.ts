/**
 * The fork's part of the docs site's What's new (scripts/docs-site-whats-new.ts;
 * .capabilities/upstream-releases-credit-their-own-notes.md). A fork build stands on an upstream
 * release, and an upstream merge can also bring in upstream's main past that release, so a fork
 * build's history holds upstream's notes as well as the fork's own. Each upstream release counts its
 * changes from the upstream release before it, and each fork build from the fork build before it,
 * keeping only the notes the fork itself added, which .capabilities/contents.mjs tells from upstream's.
 * Plain Node type stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isForkVersion } from "../src/shared/semver.ts";

/**
 * The stable a release's changes are counted from, among every stable version newest first: for an
 * upstream release the upstream release before it, and for a fork build the fork build before it, or
 * the upstream release before it where no fork build came earlier.
 */
export function stableBefore(versions: readonly string[], index: number): string | undefined {
  const older = versions.slice(index + 1);
  const upstream = older.find((version) => !isForkVersion(version));
  return isForkVersion(versions[index] ?? "") ? (older.find(isForkVersion) ?? upstream) : upstream;
}

/**
 * A release with, for a fork build, only the notes the fork itself added. Any other release is kept as
 * it is, and so is every release in a checkout with no fork ledger, as upstream's own checkout is.
 */
export function forkOwnNotes(root: string): <T extends { version: string; entryIds: string[] }>(release: T) => T {
  const contents = join(root, ".capabilities", "contents.mjs");
  if (!existsSync(contents)) return (release) => release;
  const listed = JSON.parse(execFileSync(process.execPath, [contents], { cwd: root, encoding: "utf8" })) as
    | { id: string }[]
    | null;
  // Part of the history would read as all of it: contents.mjs prints null, and says why, where the
  // history does not reach back to where the fork began.
  if (listed === null)
    throw new Error("What's new tells the fork's own notes from its whole history: fetch full history (fetch-depth: 0)");
  const own = new Set(listed.map(({ id }) => id));
  return (release) =>
    isForkVersion(release.version) ? { ...release, entryIds: release.entryIds.filter((id) => own.has(id)) } : release;
}
