import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { forkRelease } from "../scripts/fork-release.mjs";
import { scratchDir } from "./helpers/scratchDirs.ts";

// Read from the fork's installed 0.8.20 build: its commit and the first three changes its
// self-map.json lists.
const COMMIT = "43febfb51d3fc6579a2b778240f5ede3d9c67f0b";
const CONTENTS = [
  {
    id: "hats-line-height",
    title: "Cursorless hats sit above the words instead of over the line above",
    kind: "improvement",
    landed: "2026-12-21",
  },
  {
    id: "opencode-open-source-models",
    title: "Big Pickle and two more OpenCode free models take open-source work",
    kind: "feature",
    landed: "2026-12-21",
  },
  {
    id: "moved-task-drops-old-publication",
    title: "A task moved to another repository now publishes there",
    kind: "fix",
    landed: "2026-12-21",
  },
];

/**
 * A packaged app laid out unpacked (Resources/app/package.json); reading app.asar is the
 * release gate's own, tested in verify-fork-release-cli.test.ts.
 */
function builtApp(version: string): string {
  const app = join(scratchDir("fork-release-app-"), "Infinitary.app");
  const resources = join(app, "Contents", "Resources");
  mkdirSync(join(resources, "app"), { recursive: true });
  writeFileSync(
    join(resources, "app", "package.json"),
    JSON.stringify({ name: "infinitary", version }),
  );
  writeFileSync(
    join(resources, "self-map.json"),
    JSON.stringify({ version, commit: COMMIT, contents: CONTENTS }),
  );
  return app;
}

describe("a fork build's release", () => {
  it("names the project's release stage in its title when one is given, FORK-1860", () => {
    const app = builtApp("0.8.20+20261221.2350");
    expect(forkRelease(app, { stage: "Alpha 1" }).request?.name).toBe(
      "Infinitary fork 0.8.20+20261221.2350 (Alpha 1)",
    );
    expect(forkRelease(app).request?.name).toBe("Infinitary fork 0.8.20+20261221.2350");
  });

  it("is tagged with the build's fork version at the commit it was built from", () => {
    const { problems, request } = forkRelease(builtApp("0.8.20+20261221.2350"));

    expect(problems).toEqual([]);
    expect(request).toMatchObject({
      tag_name: "v0.8.20+20261221.2350",
      target_commitish: COMMIT,
      name: "Infinitary fork 0.8.20+20261221.2350",
      prerelease: false,
    });
    expect(request?.body).toContain(
      `upstream Infinitary 0.8.20 with this fork's own changes, built from commit ${COMMIT}.`,
    );
    expect(request?.body).toContain(
      [
        "## What this build adds to upstream 0.8.20",
        "",
        "- Cursorless hats sit above the words instead of over the line above (improvement, 2026-12-21)",
        "- Big Pickle and two more OpenCode free models take open-source work (feature, 2026-12-21)",
        "- A task moved to another repository now publishes there (fix, 2026-12-21)",
      ].join("\n"),
    );
  });

  it("is a prerelease standing on upstream's number for a fork alpha", () => {
    const { problems, request } = forkRelease(builtApp("0.8.20-alpha.3+20261222.0915"));

    expect(problems).toEqual([]);
    expect(request).toMatchObject({ tag_name: "v0.8.20-alpha.3+20261222.0915", prerelease: true });
    expect(request?.body).toContain("upstream Infinitary 0.8.20 with this fork's own changes");
  });

  // An older fork build still installed is named like an upstream alpha, so it gets no release.
  it("is refused for a build whose version is not a fork release number", () => {
    const { problems, request } = forkRelease(builtApp("0.8.14-alpha.113-1"));

    expect(request).toBeUndefined();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      "0.8.14-alpha.113-1 does not carry its build's date and 24-hour time",
    );
  });
});
