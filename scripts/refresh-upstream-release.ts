/**
 * Writes the upstream release the fork's phone builds are named after
 * (scripts/upstream-release.ts) from the stable release tags an upstream
 * commit holds. The fork's upstream merge runs it with the merge's upstream
 * side (.capabilities/merge/README.md, step 3), and the merge records that
 * same commit in .capabilities/upstream-sync.md (tests/upstream-release.test.ts
 * holds the two together). It reads only tags and history, so a clone without
 * upstream's file contents can run it, but it needs upstream's tags.
 *
 *   node scripts/refresh-upstream-release.ts [<upstream commit>]   the commit .capabilities/upstream-sync.md records when none is named
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { carriedCommit } from "./upstream-files.ts";
import { readUpstreamRelease, releaseToRecord, UPSTREAM_RELEASE, upstreamReleaseText } from "./upstream-release.ts";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const commit = git(["rev-parse", "--verify", `${process.argv[2] ?? carriedCommit(root)}^{commit}`]).trim();
  const tags = git(["tag", "--merged", commit, "--list", "v*"]).split("\n").filter(Boolean);
  const version = releaseToRecord(readUpstreamRelease(root).version, tags);
  writeFileSync(join(root, UPSTREAM_RELEASE), upstreamReleaseText(commit, version));
}
