/**
 * The upstream files the fork's size check leaves alone (docs/testing.md,
 * "The size check"). The captain's rule for this fork: "never split or
 * restructure an upstream file to meet the file-size limit. If the fork's
 * lines push an upstream file over the limit, going over is fine", and "the
 * limit still applies to files the fork itself owns". Upstream may refactor
 * the same file differently, so a split on the fork's side makes every later
 * upstream merge harder.
 *
 * `UPSTREAM_CODE_FILES` names each code file upstream has at the upstream
 * commit the fork carries (.capabilities/upstream-sync.md), one path a line
 * in name order, under a line naming that commit. A path it lacks is the
 * fork's own, so a file the fork adds meets the limit from its first change,
 * and a tree without the list holds every file to it. Each upstream merge
 * rewrites the list from upstream's tree (scripts/refresh-upstream-files.ts).
 * Plain Node type stripping, no install, as the size check itself.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const UPSTREAM_CODE_FILES = ".capabilities/upstream-code-files.txt";
export const UPSTREAM_SYNC = ".capabilities/upstream-sync.md";

const HEADER = [
  "# The code files upstream has, which the size check leaves alone; it holds every other code file to its limit (scripts/upstream-files.ts).",
  "# Rewritten from upstream's tree at each merge by node scripts/refresh-upstream-files.ts <upstream commit>; never edited by hand.",
];
const COMMIT_LINE = /^# Upstream commit: ([0-9a-f]{40})$/m;

/** The list: the upstream commit it was read at, and upstream's code files there. */
export type UpstreamFiles = { commit: string | undefined; paths: ReadonlySet<string> };

/** Paths in order: by UTF-16 code unit, the same on every computer. */
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function upstreamFilesText(commit: string, paths: Iterable<string>): string {
  const sorted = [...new Set(paths)].sort(byName);
  return `${[...HEADER, `# Upstream commit: ${commit}`, ...sorted].join("\n")}\n`;
}

export function parseUpstreamFiles(text: string): UpstreamFiles {
  const paths = text.split("\n").filter((line) => line !== "" && !line.startsWith("#"));
  return { commit: COMMIT_LINE.exec(text)?.[1], paths: new Set(paths) };
}

export function readUpstreamFiles(root: string): UpstreamFiles {
  const path = join(root, UPSTREAM_CODE_FILES);
  if (!existsSync(path)) return { commit: undefined, paths: new Set() };
  return parseUpstreamFiles(readFileSync(path, "utf8"));
}

/** The upstream commit a version of `.capabilities/upstream-sync.md` names, when it names one. */
export function carriedCommitIn(text: string): string | undefined {
  return /Upstream commit: `([0-9a-f]{40})`/.exec(text)?.[1];
}

/** The upstream commit whose content the fork's main carries, as `.capabilities/upstream-sync.md` records it. */
export function carriedCommit(root: string): string {
  const commit = carriedCommitIn(readFileSync(join(root, UPSTREAM_SYNC), "utf8"));
  if (!commit) throw new Error(`${UPSTREAM_SYNC} names no upstream commit`);
  return commit;
}

/**
 * `sizes` less each file upstream has, but for the files `keep` names: the
 * ceiling's own list (`OVER_CEILING`) keeps its files, so an entry still
 * reads its file's length and leaves the list once the file is back under.
 */
export function exceptUpstream<T>(
  sizes: Readonly<Record<string, T>>,
  upstream: ReadonlySet<string>,
  keep: readonly string[] = [],
): Record<string, T> {
  const kept = new Set(keep);
  return Object.fromEntries(Object.entries(sizes).filter(([path]) => kept.has(path) || !upstream.has(path)));
}

/** The size check's readings of the files the fork owns, by the list in the working copy at `root`. */
export function forkOwnedSizes<T>(
  root: string,
  sizes: Readonly<Record<string, T>>,
  keep: readonly string[] = [],
): Record<string, T> {
  return exceptUpstream(sizes, readUpstreamFiles(root).paths, keep);
}
