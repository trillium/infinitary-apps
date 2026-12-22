import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SIZE_CEILING,
  SIZE_WARNING_LINE,
  sizeHeadroom,
  sizeProblems,
  sizeSplits,
  sizeWarnings,
} from "../scripts/file-sizes.ts";
import {
  carriedCommit,
  exceptUpstream,
  readUpstreamFiles,
  UPSTREAM_CODE_FILES,
  upstreamFilesText,
} from "../scripts/upstream-files.ts";

/**
 * The fork's size check leaves upstream's files alone (scripts/upstream-files.ts). The
 * captain's words: "never split or restructure an upstream file to meet the file-size limit.
 * If the fork's lines push an upstream file over the limit, going over is fine. ... The limit
 * still applies to files the fork itself owns." Each case reads the project's own list.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const list = readUpstreamFiles(ROOT);
const UPSTREAM = "scripts/file-sizes.ts";
// Each path named here makes this file a literal-path reader of it (scripts/unit-reach.ts), and
// tests/unit-reach.test.ts expects every reader of src/core/services.ts to be reached from the
// owners split out of it, so the second upstream file is one whose readers no reach case gathers.
const UPSTREAM_TOO = "src/renderer/src/plugins/frames/frameController.ts";
const FORK = "scripts/upstream-files.ts";
const FORK_TOO = "scripts/english-only.ts";
const ADDED = "scripts/size-check-new-fork-file.ts";
const LISTED = "tests/helpers/phoneHome.ts";
const named = (lines: string[]) => lines.map((line) => line.split(":")[0]);

describe("the list of upstream's code files", () => {
  it("names upstream's files and none of the fork's own", () => {
    for (const path of [UPSTREAM, UPSTREAM_TOO]) expect(list.paths.has(path), path).toBe(true);
    for (const path of [FORK, FORK_TOO, ADDED]) expect(list.paths.has(path), path).toBe(false);
  });

  it("was read at the upstream commit the fork carries, so a merge moves both together", () => {
    expect(list.commit).toBe(carriedCommit(ROOT));
  });

  it("is as the refresh writes it: its commit, then one path a line, each once and in name order", () => {
    expect(readFileSync(join(ROOT, UPSTREAM_CODE_FILES), "utf8")).toBe(
      upstreamFilesText(list.commit ?? "", list.paths),
    );
    const commit = "7fdd090c221615d6bb16fc8f8e7b7f60e6698de7";
    expect(upstreamFilesText(commit, [UPSTREAM_TOO, UPSTREAM, UPSTREAM])).toBe(
      [
        "# The code files upstream has, which the size check leaves alone; it holds every other code file to its limit (scripts/upstream-files.ts).",
        "# Rewritten from upstream's tree at each merge by node scripts/refresh-upstream-files.ts <upstream commit>; never edited by hand.",
        `# Upstream commit: ${commit}`,
        UPSTREAM,
        UPSTREAM_TOO,
        "",
      ].join("\n"),
    );
  });
});

describe("the size check in this fork", () => {
  it("passes a change that pushes an upstream file past the warning line, and refuses the fork's own", () => {
    const before = { [UPSTREAM_TOO]: 1800, [FORK]: 1790, [ADDED]: undefined };
    const after = { [UPSTREAM_TOO]: 1805, [FORK]: 1801, [ADDED]: 1801 };
    expect(named(sizeHeadroom(before, after))).toContain(UPSTREAM_TOO);
    expect(named(sizeHeadroom(before, exceptUpstream(after, list.paths)))).toEqual([ADDED, FORK]);
  });

  it("passes an upstream file over the ceiling and refuses a fork file over it, keeping the ceiling's list", () => {
    const sizes = { [UPSTREAM_TOO]: 2001, [LISTED]: 3462, [FORK]: 2001, [FORK_TOO]: 120 };
    const problems = sizeProblems(exceptUpstream(sizes, list.paths, [LISTED]), [LISTED]);
    expect(problems).toEqual([
      `${FORK}: 2001 lines, over the ${SIZE_CEILING}-line ceiling; split it along its owners (the list in scripts/file-sizes.ts only shrinks)`,
    ]);
  });

  it("warns of and splits no upstream file, and still the fork's own at the line", () => {
    const sizes = {
      [UPSTREAM]: SIZE_WARNING_LINE,
      [UPSTREAM_TOO]: SIZE_WARNING_LINE,
      [FORK]: SIZE_WARNING_LINE,
      [FORK_TOO]: 1790,
    };
    const forkOwned = exceptUpstream(sizes, list.paths);
    expect(named(sizeWarnings(forkOwned, []))).toEqual([FORK, FORK_TOO]);
    expect(sizeSplits(forkOwned, [])).toEqual([FORK]);
  });
});
