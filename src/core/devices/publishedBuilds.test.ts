import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { FarBuilds } from "./farBuilds";
import { LINUX, MACOS } from "./farSystems";
import { publishedBuildsFor } from "./publishedBuilds";

// FORK-392: a fork's own build never hands another computer a build from
// outside the fork. Its version number can match a published release's, as
// 0.8.17 does here with that release's real checksum file, so the stamp alone
// keeps a Mac it adds from downloading the release in place of this Mac's copy.
const version = "0.8.17";
const zip = "https://downloads.getinfinitary.com/releases/v0.8.17/Infinitary-0.8.17-universal.zip";
const zipSha256 = "7bf236b8fe29ade451129cc310a9180725f0e3b87433e5b75adcce78ff544739";
const ownBundle = "/Applications/Infinitary.app";

afterEach(() => {
  vi.restoreAllMocks();
});

function installedHome(updatesOff: boolean) {
  const requests: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    requests.push(url);
    return url === `${zip}.sha256`
      ? new Response(`${zipSha256}  Infinitary-0.8.17-universal.zip\n`)
      : new Response(null, { status: 404 });
  });
  const published = publishedBuildsFor(
    { packaged: true, flavor: "release", version, ...(updatesOff ? { updatesOff } : {}) },
    { dir: join(scratchDir("infinitary-published-builds-"), "builds") },
  );
  return { requests, builds: new FarBuilds({ own: () => ownBundle, published, chip: "arm64" }) };
}

it("a build stamped to take no updates sends its own copy and asks no published release", async () => {
  const stamped = installedHome(true);
  expect(await stamped.builds.downloadFor(MACOS, "arm64")).toBeNull();
  expect(await stamped.builds.for(MACOS, "arm64")).toEqual({ form: "bundle", path: ownBundle });
  expect(await stamped.builds.for(LINUX, "x64")).toEqual({ refusal: "cannot-send" });
  expect(stamped.requests).toEqual([]);
  vi.restoreAllMocks();
  // The same installed release with no stamp finds the published zip at that version.
  const release = installedHome(false);
  expect(await release.builds.downloadFor(MACOS, "arm64")).toEqual({ url: zip, sha256: zipSha256 });
});
