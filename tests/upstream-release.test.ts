import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { carriedCommit } from "../scripts/upstream-files.ts";
import {
  newestStableRelease,
  readUpstreamRelease,
  releaseTagsToFetch,
  releaseToRecord,
  UPSTREAM_RELEASE,
  upstreamReleaseText,
} from "../scripts/upstream-release.ts";

/**
 * The fork's phone builds take the upstream release the fork carries as their version and Home Screen name
 * (docs/ios.md, "The release a fork phone build names"), because the captain asked that the iPhone app's name
 * always carry its release version. Each case reads the project's own record or tags shaped like upstream's.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const record = readUpstreamRelease(ROOT);
// Tags a fork clone holds once upstream's are fetched: upstream's stables and alphas, the fork's own release with
// its build stamp, and an older stable whose patch number sorts after 20 as text.
const TAGS = [
  "v0.8.9",
  "v0.8.13",
  "v0.8.19",
  "v0.8.20",
  "v0.8.20-alpha.241",
  "v0.8.21-alpha.247",
  "v0.8.20+20261221.2350",
];

describe("the upstream release the phone builds are named after", () => {
  it("was read at the upstream commit the fork carries, so an upstream merge moves both together", () => {
    expect(record.commit).toBe(carriedCommit(ROOT));
  });

  it("is as the refresh writes it", () => {
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(readFileSync(join(ROOT, UPSTREAM_RELEASE), "utf8")).toBe(
      upstreamReleaseText(record.commit ?? "", record.version ?? ""),
    );
  });
});

describe("the release an upstream commit's tags name", () => {
  it("is the newest stable release, passing over alphas, the fork's own builds and text order", () => {
    expect(newestStableRelease(TAGS)).toBe("0.8.20");
    expect(releaseToRecord("0.8.20", TAGS)).toBe("0.8.20");
    expect(releaseToRecord("0.8.19", [...TAGS, "v0.8.21"])).toBe("0.8.21");
  });

  it("is refused when no stable release is among them, since a clone without upstream's tags has none", () => {
    expect(() => releaseToRecord("0.8.20", ["v0.8.21-alpha.247", "v0.8.20+20261221.2350"])).toThrow(
      /holds no stable release tag; fetch upstream's tags/,
    );
  });

  it("is refused when older than the one recorded, so stale tags never rename the phone builds backward", () => {
    expect(() => releaseToRecord("0.8.20", ["v0.8.13", "v0.8.19"])).toThrow(
      "the newest stable release the upstream commit holds is 0.8.19, older than the recorded 0.8.20",
    );
  });
});

describe("the upstream release tags the docs site's check fetches", () => {
  // The fork's What's new reads each upstream release from its tag, which a squashed upstream merge leaves
  // out of the fork's history, so the check fetches the ones it lacks from upstream
  // (scripts/fetch-upstream-release-tags.ts). Upstream's tags as its repository lists them, and the fork's
  // repository's own.
  const upstream = [
    "v0.8.13",
    "v0.8.14",
    "v0.8.19",
    "v0.8.20",
    "v0.8.20-alpha.241",
    "v0.8.21",
    "v0.8.21-alpha.247",
  ];
  const held = ["v0.8.13", "v0.8.14-alpha.93", "v0.8.20+20261221.2350", "v0.8.20+20261223.0906"];

  it("are the stable ones up to the release the fork carries, oldest first, but none the checkout holds", () => {
    expect(releaseTagsToFetch("0.8.20", upstream, held)).toEqual(["v0.8.14", "v0.8.19", "v0.8.20"]);
  });
});
