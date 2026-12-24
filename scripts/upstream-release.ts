/**
 * The upstream release the fork's main carries, which the fork's phone builds
 * take as their version and put in their Home Screen name (docs/ios.md, "The
 * release a fork phone build names"). The captain asked that the iPhone app's
 * name always carry its release version, with no hand edit at each rebuild.
 *
 * `UPSTREAM_RELEASE` is an xcconfig both phone overlays include: the upstream
 * commit it was read at, then `INF_UPSTREAM_RELEASE`, the newest stable
 * release of upstream's that commit holds. Each upstream merge rewrites it
 * (scripts/refresh-upstream-release.ts), and tests/upstream-release.test.ts
 * holds its commit to the one .capabilities/upstream-sync.md records, so a
 * merge cannot leave the phone builds named after the release before it.
 * Plain Node type stripping, no install.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const UPSTREAM_RELEASE = "ios/Infinitary/UpstreamRelease.xcconfig";

const HEADER = [
  "// The upstream release the fork's main carries, which names the fork's phone builds (docs/ios.md, \"The release a fork phone build names\").",
  "// Rewritten at each upstream merge by node scripts/refresh-upstream-release.ts <upstream commit>; never edited by hand.",
];
const COMMIT_LINE = /^\/\/ Upstream commit: ([0-9a-f]{40})$/m;
const VERSION_LINE = /^INF_UPSTREAM_RELEASE = (\S+)$/m;
/** Upstream's stable tags only: its alphas carry `-alpha.N`, and the fork's own releases a `+` build stamp. */
const STABLE_TAG = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

export type UpstreamRelease = { commit: string | undefined; version: string | undefined };

const parts = (version: string): number[] => version.split(".").map(Number);

/** Whether X.Y.Z `a` comes before `b`. */
function earlier(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
}

/** The newest stable release among git tags, as X.Y.Z, or undefined when none is a stable release. */
export function newestStableRelease(tags: Iterable<string>): string | undefined {
  let newest: string | undefined;
  for (const tag of tags) {
    if (!STABLE_TAG.test(tag)) continue;
    const version = tag.slice(1);
    if (newest === undefined || earlier(newest, version)) newest = version;
  }
  return newest;
}

/**
 * The release to record from the tags an upstream commit holds. It refuses none, and one older than `recorded`: a
 * clone without upstream's newer tags would otherwise name the phone builds after an old release.
 */
export function releaseToRecord(recorded: string | undefined, tags: Iterable<string>): string {
  const version = newestStableRelease(tags);
  if (version === undefined) throw new Error("the upstream commit holds no stable release tag; fetch upstream's tags (git fetch upstream --tags)");
  if (recorded !== undefined && earlier(version, recorded))
    throw new Error(`the newest stable release the upstream commit holds is ${version}, older than the recorded ${recorded}; fetch upstream's tags (git fetch upstream --tags)`);
  return version;
}

/**
 * Upstream's stable release tags among `upstream`, up to the release the fork carries, that a checkout holding the
 * tags `held` lacks, oldest first (scripts/fetch-upstream-release-tags.ts).
 */
export function releaseTagsToFetch(carried: string, upstream: Iterable<string>, held: Iterable<string>): string[] {
  const have = new Set(held);
  return [...upstream]
    .filter((tag) => STABLE_TAG.test(tag) && !earlier(carried, tag.slice(1)) && !have.has(tag))
    .sort((a, b) => (earlier(a.slice(1), b.slice(1)) ? -1 : 1));
}

export function upstreamReleaseText(commit: string, version: string): string {
  return `${[...HEADER, `// Upstream commit: ${commit}`, `INF_UPSTREAM_RELEASE = ${version}`].join("\n")}\n`;
}

export function parseUpstreamRelease(text: string): UpstreamRelease {
  return { commit: COMMIT_LINE.exec(text)?.[1], version: VERSION_LINE.exec(text)?.[1] };
}

export function readUpstreamRelease(root: string): UpstreamRelease {
  const path = join(root, UPSTREAM_RELEASE);
  if (!existsSync(path)) return { commit: undefined, version: undefined };
  return parseUpstreamRelease(readFileSync(path, "utf8"));
}
