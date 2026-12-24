/**
 * Fetches into this checkout the stable release tags of upstream's, up to the release the fork carries
 * (scripts/upstream-release.ts), that it lacks. The fork takes each upstream release in as one squashed
 * commit, so the release's own commits reach a fork checkout only through its tag, and the docs site's
 * What's new reads each release from its tag (.capabilities/upstream-releases-credit-their-own-notes.md).
 * The docs site's check runs it after its checkout (.github/workflows/docs-site.yml).
 *
 * It names each tag it fetches, and no refspec forces, so it never moves a tag the checkout holds. It
 * fetches the files' contents too, some 340 MB for upstream 0.8.14 to 0.8.20 where the checkout holds
 * none of their history. A fetch without them makes upstream the checkout's source for every object
 * it lacks, and What's new looks up the commits of the 234 releases archived from earlier
 * repositories, which upstream does not hold, so each lookup would be a failed fetch of 4 to 12 seconds.
 *
 *   node scripts/fetch-upstream-release-tags.ts [<upstream repository>]   upstream's public repository when none is named
 */
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readUpstreamRelease, releaseTagsToFetch, UPSTREAM_RELEASE } from "./upstream-release.ts";

const UPSTREAM = "https://github.com/infinitary-labs/infinitary-apps.git";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const lines = (text: string) => text.split("\n").filter(Boolean);
  const upstream = process.argv[2] ?? UPSTREAM;
  const carried = readUpstreamRelease(root).version;
  if (carried === undefined) throw new Error(`${UPSTREAM_RELEASE} names no upstream release`);
  const listed = lines(git(["ls-remote", "--tags", "--refs", upstream, "refs/tags/v*"])).map((line) =>
    line.replace(/^\S+\trefs\/tags\//, ""),
  );
  const tags = releaseTagsToFetch(carried, listed, lines(git(["tag", "--list", "v*"])));
  if (tags.length === 0) console.log(`This checkout holds upstream's release tags up to ${carried}.`);
  else {
    const refspecs = tags.map((tag) => `refs/tags/${tag}:refs/tags/${tag}`);
    git(["fetch", "--quiet", "--no-tags", upstream, ...refspecs]);
    console.log(`Fetched upstream's ${tags.join(", ")}.`);
  }
}

// Scratch probe of the docs site check's path filter; never merged.
